-- Japi Orga · Push-Benachrichtigungen (Chat + Erinnerungen)
-- Ablauf: Neue Chat-Nachricht → Trigger ruft die Edge Function "bright-endpoint" (im Dashboard angelegt) auf.
--         Alle 15 Minuten ruft pg_cron dieselbe Funktion auf, die prüft, ob eine Erinnerung fällig ist.
-- Die Edge Function vertraut nur der Datenbank (liest Nachricht/Einträge selbst), nie dem Aufruf.

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

-- ---------------------------------------------------------------- Geräte, die Push bekommen
create table if not exists public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null references public.families(id) on delete cascade,
  member_id   uuid not null references public.members(id) on delete cascade,
  endpoint    text not null unique check (char_length(endpoint) <= 1000),
  p256dh      text not null check (char_length(p256dh) <= 200),
  auth        text not null check (char_length(auth) <= 100),
  chat        boolean not null default true,
  reminders   boolean not null default true,
  created_at  timestamptz not null default now()
);
create index if not exists push_subscriptions_family_idx on public.push_subscriptions (family_id);
alter table public.push_subscriptions enable row level security;

drop policy if exists "Eigene Geräte lesen" on public.push_subscriptions;
create policy "Eigene Geräte lesen" on public.push_subscriptions
  for select to authenticated using (member_id = (select public.my_member_id()));
drop policy if exists "Eigene Geräte löschen" on public.push_subscriptions;
create policy "Eigene Geräte löschen" on public.push_subscriptions
  for delete to authenticated using (member_id = (select public.my_member_id()));
grant select, delete on public.push_subscriptions to authenticated;

-- Speichern über RPC: dasselbe Handy kann vorher einem anderen (alten) Mitglied gehört haben
create or replace function public.save_push_subscription(
  p_endpoint text, p_p256dh text, p_auth text, p_chat boolean default true, p_reminders boolean default true
) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare v_member uuid := public.my_member_id(); v_family uuid := public.my_family_id();
begin
  if v_member is null then raise exception 'not_member'; end if;
  if p_endpoint !~ '^https://' then raise exception 'invalid_endpoint'; end if;
  insert into public.push_subscriptions (family_id, member_id, endpoint, p256dh, auth, chat, reminders)
  values (v_family, v_member, p_endpoint, p_p256dh, p_auth, p_chat, p_reminders)
  on conflict (endpoint) do update
    set family_id = excluded.family_id, member_id = excluded.member_id,
        p256dh = excluded.p256dh, auth = excluded.auth,
        chat = excluded.chat, reminders = excluded.reminders;
end $$;
revoke execute on function public.save_push_subscription(text, text, text, boolean, boolean) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, boolean, boolean) to authenticated;

-- ---------------------------------------------------------------- Schon verschickte Erinnerungen (gegen Doppelte)
create table if not exists public.push_sent (
  key      text primary key,
  sent_at  timestamptz not null default now()
);
alter table public.push_sent enable row level security;
revoke all on public.push_sent from anon, authenticated;

-- ---------------------------------------------------------------- Aufruf der Edge Function
create or replace function public.call_push_function(p_body jsonb)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform net.http_post(
    url     := 'https://eecoritjpkeuulhdwrjs.supabase.co/functions/v1/bright-endpoint',
    body    := p_body,
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 8000
  );
end $$;
revoke execute on function public.call_push_function(jsonb) from public, anon, authenticated;

create or replace function public.on_message_push()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.call_push_function(jsonb_build_object('message_id', new.id));
  return null;
exception when others then
  return null; -- Chat darf nie an Push scheitern
end $$;
revoke execute on function public.on_message_push() from public, anon, authenticated;

drop trigger if exists messages_push on public.messages;
create trigger messages_push after insert on public.messages
  for each row execute function public.on_message_push();

-- ---------------------------------------------------------------- Alle 15 Minuten Erinnerungen prüfen
select cron.unschedule('japi-reminders') where exists (select 1 from cron.job where jobname = 'japi-reminders');
select cron.schedule('japi-reminders', '*/15 * * * *', $$ select public.call_push_function('{"cron": true}'::jsonb) $$);
