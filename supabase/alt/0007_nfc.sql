-- Japi Orga · NFC-Sticker
-- Sticker-Link: https://japi-orga.vercel.app/n/<nfc_token>/<task_id>
-- Funktioniert auch ohne Anmeldung (iPhone öffnet NFC-Links in Safari, nicht in der installierten App).
-- Wer den Sticker-Code kennt, kann nur für diese Familie Aufgaben eintragen, sonst nichts lesen oder ändern.

alter table public.families add column if not exists nfc_token text;
update public.families
  set nfc_token = left(replace(gen_random_uuid()::text, '-', ''), 20)
  where nfc_token is null;
alter table public.families alter column nfc_token set not null;
alter table public.families
  alter column nfc_token set default left(replace(gen_random_uuid()::text, '-', ''), 20);
create unique index if not exists families_nfc_token_idx on public.families (nfc_token);

-- Neuer Code (alte Sticker funktionieren dann nicht mehr)
create or replace function public.rotate_nfc_token()
returns text
language plpgsql volatile security definer set search_path = ''
as $$
declare v text := left(replace(gen_random_uuid()::text, '-', ''), 20);
begin
  if public.my_family_id() is null then raise exception 'not_member'; end if;
  update public.families set nfc_token = v where id = public.my_family_id();
  return v;
end $$;
revoke execute on function public.rotate_nfc_token() from public, anon;
grant execute on function public.rotate_nfc_token() to authenticated;

-- ---------------------------------------------------------------- Infos für den Sticker-Bildschirm
create or replace function public.nfc_info(p_token text, p_task_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare f public.families; t public.tasks;
begin
  select * into f from public.families where nfc_token = p_token;
  if not found then raise exception 'invalid_token'; end if;
  select * into t from public.tasks where id = p_task_id and family_id = f.id and not archived;
  if not found then raise exception 'invalid_task'; end if;
  return jsonb_build_object(
    'dog_name', f.dog_name,
    'double_feed_hours', f.double_feed_hours,
    'task', jsonb_build_object('id', t.id, 'kind', t.kind, 'name', t.name, 'emoji', t.emoji, 'times_per_day', t.times_per_day, 'options', to_jsonb(t.options)),
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'display_name', m.display_name, 'emoji', m.emoji, 'user_id_is_me', m.user_id = auth.uid()) order by m.created_at)
                         from public.members m where m.family_id = f.id), '[]'::jsonb),
    'today', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'member_id', l.member_id, 'done_at', l.done_at, 'choice', l.choice) order by l.done_at desc)
                       from public.logs l where l.task_id = t.id and l.done_at > now() - interval '24 hours'), '[]'::jsonb)
  );
end $$;
revoke execute on function public.nfc_info(text, uuid) from public;
grant execute on function public.nfc_info(text, uuid) to anon, authenticated;

-- ---------------------------------------------------------------- Eintragen per Sticker
create or replace function public.nfc_log(p_token text, p_task_id uuid, p_member_id uuid, p_choice text default null)
returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare f public.families; v_id uuid;
begin
  select * into f from public.families where nfc_token = p_token;
  if not found then raise exception 'invalid_token'; end if;
  if not exists (select 1 from public.tasks where id = p_task_id and family_id = f.id and not archived) then raise exception 'invalid_task'; end if;
  if not exists (select 1 from public.members where id = p_member_id and family_id = f.id) then raise exception 'member_not_found'; end if;
  -- Doppelt gescannt? Innerhalb von 60 Sekunden nicht nochmal eintragen.
  select id into v_id from public.logs
    where task_id = p_task_id and member_id = p_member_id and done_at > now() - interval '60 seconds'
    order by done_at desc limit 1;
  if v_id is not null then return v_id; end if;
  insert into public.logs (family_id, task_id, member_id, source, choice)
  values (f.id, p_task_id, p_member_id, 'nfc', nullif(left(trim(coalesce(p_choice, '')), 40), ''))
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.nfc_log(text, uuid, uuid, text) from public;
grant execute on function public.nfc_log(text, uuid, uuid, text) to anon, authenticated;

-- Rückgängig (nur frische NFC-Einträge)
create or replace function public.nfc_undo(p_token text, p_log_id uuid)
returns void
language sql volatile security definer set search_path = ''
as $$
  delete from public.logs l
  using public.families f
  where f.nfc_token = p_token and l.family_id = f.id and l.id = p_log_id
    and l.source = 'nfc' and l.done_at > now() - interval '10 minutes';
$$;
revoke execute on function public.nfc_undo(text, uuid) from public;
grant execute on function public.nfc_undo(text, uuid) to anon, authenticated;
