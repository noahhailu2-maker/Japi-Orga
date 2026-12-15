-- Japi komplett, in einem EIGENEN Schema "japi".
-- Für ein Supabase-Projekt, in dem schon eine andere App liegt. Fasst das Schema "public" nicht an.
-- Einmal komplett ausführen. Geht etwas schief, wird nichts übernommen (eine Transaktion).
begin;

create schema japi;
grant usage on schema japi to authenticated;

-- Japi Orga · Schritt 1: Familie, Mitglieder, Beitritts-Code
-- Jedes Gerät meldet sich anonym an (auth.uid()) und gehört genau zu einer Familie.


-- ---------------------------------------------------------------- Tabellen
create table japi.families (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 60),
  dog_name    text not null default 'Japi' check (char_length(dog_name) between 1 and 40),
  join_code   text not null unique check (join_code ~ '^[A-Z2-9]{6}$'),
  created_at  timestamptz not null default now()
);

create table japi.members (
  id            uuid primary key default gen_random_uuid(),
  family_id     uuid not null references japi.families(id) on delete cascade,
  user_id       uuid not null unique references auth.users(id) on delete cascade,
  display_name  text not null check (char_length(display_name) between 1 and 30),
  emoji         text not null check (char_length(emoji) between 1 and 16),
  created_at    timestamptz not null default now()
);
create index members_family_id_idx on japi.members (family_id);

-- ---------------------------------------------------------------- Helfer
-- Familie des angemeldeten Geräts (security definer, damit RLS nicht rekursiv wird)
create or replace function japi.my_family_id()
returns uuid
language sql stable security definer set search_path = ''
as $$
  select family_id from japi.members where user_id = (select auth.uid())
$$;

-- Lesbarer Code ohne verwechselbare Zeichen (kein 0/O, 1/I/L)
create or replace function japi.generate_join_code()
returns text
language plpgsql volatile set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  code text;
begin
  loop
    code := '';
    for i in 1..6 loop
      code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from japi.families f where f.join_code = code);
  end loop;
  return code;
end
$$;

-- ---------------------------------------------------------------- RLS
alter table japi.families enable row level security;
alter table japi.members  enable row level security;

create policy "Familie sieht sich selbst" on japi.families
  for select to authenticated using (id = (select japi.my_family_id()));

create policy "Familie darf Name/Hund ändern" on japi.families
  for update to authenticated
  using (id = (select japi.my_family_id()))
  with check (id = (select japi.my_family_id()));

create policy "Mitglieder sehen ihre Familie" on japi.members
  for select to authenticated using (family_id = (select japi.my_family_id()));

create policy "Eigenes Profil ändern" on japi.members
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and family_id = (select japi.my_family_id()));

create policy "Familie verlassen" on japi.members
  for delete to authenticated using (user_id = (select auth.uid()));

-- Inserts nur über die Funktionen unten. join_code darf nicht per update geändert werden:
revoke update on japi.families from authenticated, anon;
grant  update (name, dog_name) on japi.families to authenticated;
revoke update on japi.members from authenticated, anon;
grant  update (display_name, emoji) on japi.members to authenticated;
revoke insert on japi.families, japi.members from authenticated, anon;

-- ---------------------------------------------------------------- RPCs
create or replace function japi.create_family(
  p_family_name text, p_dog_name text, p_display_name text, p_emoji text
)
returns japi.families
language plpgsql volatile security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  fam japi.families;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if japi.my_member_id() is not null then
    raise exception 'already_member';
  end if;

  insert into japi.families (name, dog_name, join_code)
  values (trim(p_family_name), coalesce(nullif(trim(p_dog_name), ''), 'Japi'), japi.generate_join_code())
  returning * into fam;

  insert into japi.members (family_id, user_id, display_name, emoji)
  values (fam.id, uid, trim(p_display_name), p_emoji);

  return fam;
end
$$;

create or replace function japi.join_family(
  p_code text, p_display_name text, p_emoji text
)
returns japi.families
language plpgsql volatile security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  fam japi.families;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if japi.my_member_id() is not null then
    raise exception 'already_member';
  end if;

  select * into fam from japi.families
  where join_code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if fam.id is null then raise exception 'invalid_code'; end if;

  insert into japi.members (family_id, user_id, display_name, emoji)
  values (fam.id, uid, trim(p_display_name), p_emoji);

  return fam;
end
$$;

-- Neuen Code erzeugen (z. B. wenn er in falsche Hände geraten ist)
create or replace function japi.rotate_join_code()
returns text
language plpgsql volatile security definer set search_path = ''
as $$
declare
  fid uuid := japi.my_family_id();
  code text;
begin
  if fid is null then raise exception 'not_member'; end if;
  code := japi.generate_join_code();
  update japi.families set join_code = code where id = fid;
  return code;
end
$$;

revoke execute on function japi.create_family(text, text, text, text) from public, anon;
revoke execute on function japi.join_family(text, text, text)        from public, anon;
revoke execute on function japi.rotate_join_code()                   from public, anon;
revoke execute on function japi.generate_join_code()                 from public, anon, authenticated;
grant  execute on function japi.create_family(text, text, text, text) to authenticated;
grant  execute on function japi.join_family(text, text, text)        to authenticated;
grant  execute on function japi.rotate_join_code()                   to authenticated;

-- ---------------------------------------------------------------- Realtime
alter publication supabase_realtime add table japi.members;

-- Japi Orga · Leserechte ausdrücklich vergeben.
-- Neuere Supabase-Projekte geben neuen Tabellen nicht mehr automatisch Rechte für die App.
-- Die Row-Level-Security-Regeln aus 0001 bestimmen weiterhin, wer welche Zeilen sieht.
grant select on japi.families, japi.members to authenticated;
grant update (name, dog_name) on japi.families to authenticated;
grant update (display_name, emoji) on japi.members to authenticated;
grant delete on japi.members to authenticated;
grant execute on function japi.my_family_id() to authenticated;
grant execute on function japi.create_family(text, text, text, text) to authenticated;
grant execute on function japi.join_family(text, text, text) to authenticated;
grant execute on function japi.rotate_join_code() to authenticated;

-- Japi Orga · Schritt 2: Aufgaben + Einträge (Checkliste & Verlauf)

-- ---------------------------------------------------------------- Einstellungen der Familie
alter table japi.families
  add column if not exists double_feed_hours numeric(4,1) not null default 3
    check (double_feed_hours >= 0 and double_feed_hours <= 24);
grant update (name, dog_name, double_feed_hours) on japi.families to authenticated;

-- ---------------------------------------------------------------- Tabellen
create table japi.tasks (
  id             uuid primary key default gen_random_uuid(),
  family_id      uuid not null references japi.families(id) on delete cascade,
  kind           text not null default 'custom' check (kind in ('futter', 'gassi', 'spielen', 'custom')),
  name           text not null check (char_length(name) between 1 and 40),
  emoji          text not null check (char_length(emoji) between 1 and 16),
  times_per_day  int  not null default 1 check (times_per_day between 0 and 12),
  sort           int  not null default 100,
  archived       boolean not null default false,
  created_at     timestamptz not null default now()
);
create index tasks_family_idx on japi.tasks (family_id) where not archived;

create table japi.logs (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null references japi.families(id) on delete cascade,
  task_id     uuid not null references japi.tasks(id) on delete cascade,
  member_id   uuid references japi.members(id) on delete set null,
  source      text not null default 'app' check (source in ('app', 'nfc')),
  done_at     timestamptz not null default now()
);
create index logs_family_done_idx on japi.logs (family_id, done_at desc);
create index logs_task_idx on japi.logs (task_id);
create index logs_member_idx on japi.logs (member_id);

-- ---------------------------------------------------------------- RLS
alter table japi.tasks enable row level security;
alter table japi.logs  enable row level security;

create policy "Familie sieht Aufgaben" on japi.tasks
  for select to authenticated using (family_id = (select japi.my_family_id()));
create policy "Familie legt Aufgaben an" on japi.tasks
  for insert to authenticated with check (family_id = (select japi.my_family_id()));
create policy "Familie ändert Aufgaben" on japi.tasks
  for update to authenticated
  using (family_id = (select japi.my_family_id()))
  with check (family_id = (select japi.my_family_id()));

create policy "Familie sieht Einträge" on japi.logs
  for select to authenticated using (family_id = (select japi.my_family_id()));
-- Rückgängig / Korrektur: jedes Familienmitglied darf Einträge der eigenen Familie löschen
create policy "Familie löscht Einträge" on japi.logs
  for delete to authenticated using (family_id = (select japi.my_family_id()));

-- Rechte explizit (neue Supabase-Projekte vergeben keine automatisch)
grant select, insert on japi.tasks to authenticated;
grant update (name, emoji, times_per_day, sort, archived) on japi.tasks to authenticated;
grant select, delete on japi.logs to authenticated;
-- Einträge entstehen nur über log_task() (setzt Person + Familie selbst)

-- ---------------------------------------------------------------- Standard-Aufgaben
create or replace function japi.seed_default_tasks(p_family_id uuid)
returns void
language sql volatile security definer set search_path = ''
as $$
  insert into japi.tasks (family_id, kind, name, emoji, times_per_day, sort)
  select p_family_id, v.kind, v.name, v.emoji, v.times, v.sort
  from (values
    ('futter',  'Futter',  '🍖', 3, 10),
    ('gassi',   'Gassi',   '🦮', 3, 20),
    ('spielen', 'Spielen', '🎾', 1, 30)
  ) as v(kind, name, emoji, times, sort)
  where not exists (select 1 from japi.tasks t where t.family_id = p_family_id);
$$;
revoke execute on function japi.seed_default_tasks(uuid) from public, anon, authenticated;

-- Bestehende Familien bekommen die Standard-Aufgaben
select japi.seed_default_tasks(id) from japi.families;

-- Neue Familien automatisch
create or replace function japi.on_family_created()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform japi.seed_default_tasks(new.id);
  return new;
end
$$;
revoke execute on function japi.on_family_created() from public, anon, authenticated;
create trigger family_seed_tasks after insert on japi.families
  for each row execute function japi.on_family_created();

-- ---------------------------------------------------------------- Erledigt eintragen
create or replace function japi.log_task(p_task_id uuid, p_source text default 'app')
returns japi.logs
language plpgsql volatile security definer set search_path = ''
as $$
declare
  me japi.members;
  t  japi.tasks;
  l  japi.logs;
begin
  select * into me from japi.members where user_id = auth.uid();
  if me.id is null then raise exception 'not_member'; end if;

  select * into t from japi.tasks where id = p_task_id and family_id = me.family_id and not archived;
  if t.id is null then raise exception 'task_not_found'; end if;

  insert into japi.logs (family_id, task_id, member_id, source)
  values (me.family_id, t.id, me.id, case when p_source = 'nfc' then 'nfc' else 'app' end)
  returning * into l;
  return l;
end
$$;
revoke execute on function japi.log_task(uuid, text) from public, anon;
grant  execute on function japi.log_task(uuid, text) to authenticated;

-- ---------------------------------------------------------------- Realtime
alter publication supabase_realtime add table japi.tasks, japi.logs, japi.families;

-- Japi Orga · Auswahl + Notiz pro Eintrag, Familien-Chat

-- ---------------------------------------------------------------- Auswahl pro Aufgabe
alter table japi.tasks
  add column if not exists options text[] not null default '{}'
    check (cardinality(options) <= 8);
grant update (name, emoji, times_per_day, sort, archived, options) on japi.tasks to authenticated;

update japi.tasks set options = array['Ganze Portion', 'Halbe Portion', 'Kaum gegessen']
where kind = 'futter' and options = '{}';

create or replace function japi.seed_default_tasks(p_family_id uuid)
returns void
language sql volatile security definer set search_path = ''
as $$
  insert into japi.tasks (family_id, kind, name, emoji, times_per_day, sort, options)
  select p_family_id, v.kind, v.name, v.emoji, v.times, v.sort, v.options
  from (values
    ('futter',  'Futter',  '🍖', 3, 10, array['Ganze Portion', 'Halbe Portion', 'Kaum gegessen']),
    ('gassi',   'Gassi',   '🦮', 3, 20, array[]::text[]),
    ('spielen', 'Spielen', '🎾', 1, 30, array[]::text[])
  ) as v(kind, name, emoji, times, sort, options)
  where not exists (select 1 from japi.tasks t where t.family_id = p_family_id);
$$;
revoke execute on function japi.seed_default_tasks(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- Auswahl + Notiz pro Eintrag
alter table japi.logs
  add column if not exists choice text check (char_length(choice) <= 40),
  add column if not exists note   text check (char_length(note) <= 300);

create policy "Familie ergänzt Einträge" on japi.logs
  for update to authenticated
  using (family_id = (select japi.my_family_id()))
  with check (family_id = (select japi.my_family_id()));
grant update (choice, note) on japi.logs to authenticated;

drop function if exists japi.log_task(uuid, text);
create or replace function japi.log_task(
  p_task_id uuid, p_source text default 'app', p_choice text default null, p_note text default null
)
returns japi.logs
language plpgsql volatile security definer set search_path = ''
as $$
declare
  me japi.members;
  t  japi.tasks;
  l  japi.logs;
begin
  select * into me from japi.members where user_id = auth.uid();
  if me.id is null then raise exception 'not_member'; end if;

  select * into t from japi.tasks where id = p_task_id and family_id = me.family_id and not archived;
  if t.id is null then raise exception 'task_not_found'; end if;

  insert into japi.logs (family_id, task_id, member_id, source, choice, note)
  values (me.family_id, t.id, me.id,
          case when p_source = 'nfc' then 'nfc' else 'app' end,
          nullif(trim(p_choice), ''), nullif(trim(p_note), ''))
  returning * into l;
  return l;
end
$$;
revoke execute on function japi.log_task(uuid, text, text, text) from public, anon;
grant  execute on function japi.log_task(uuid, text, text, text) to authenticated;

-- ---------------------------------------------------------------- Familien-Chat
create or replace function japi.my_member_id()
returns uuid
language sql stable security definer set search_path = ''
as $$
  select id from japi.members where user_id = (select auth.uid())
$$;
grant execute on function japi.my_member_id() to authenticated;

create table japi.messages (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null default japi.my_family_id() references japi.families(id) on delete cascade,
  member_id   uuid default japi.my_member_id() references japi.members(id) on delete set null,
  body        text not null check (char_length(trim(body)) between 1 and 1000),
  created_at  timestamptz not null default now()
);
create index messages_family_created_idx on japi.messages (family_id, created_at desc);
create index messages_member_idx on japi.messages (member_id);

alter table japi.messages enable row level security;
create policy "Familie liest Chat" on japi.messages
  for select to authenticated using (family_id = (select japi.my_family_id()));
create policy "Familie schreibt Chat" on japi.messages
  for insert to authenticated
  with check (family_id = (select japi.my_family_id()) and member_id = (select japi.my_member_id()));
create policy "Eigene Nachricht löschen" on japi.messages
  for delete to authenticated using (member_id = (select japi.my_member_id()));

grant select, delete on japi.messages to authenticated;
grant insert (body) on japi.messages to authenticated;

alter publication supabase_realtime add table japi.messages;

-- ================================================================ Mehrere Geräte pro Person
-- Auf dem iPhone öffnet der NFC-Sticker Safari. Safari und die App vom Home-Bildschirm haben
-- getrennte Speicher, also auch getrennte Anmeldungen. Beide sollen dieselbe Person sein.
create table japi.devices (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  member_id   uuid not null references japi.members(id) on delete cascade,
  created_at  timestamptz not null default now()
);
create index devices_member_idx on japi.devices (member_id);
alter table japi.devices enable row level security; -- kein direkter Zugriff, nur über Funktionen

create or replace function japi.my_member_id()
returns uuid
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select id from japi.members where user_id = (select auth.uid())),
    (select member_id from japi.devices where user_id = (select auth.uid())))
$$;

create or replace function japi.my_family_id()
returns uuid
language sql stable security definer set search_path = ''
as $$
  select family_id from japi.members where id = japi.my_member_id()
$$;

drop policy "Eigenes Profil ändern" on japi.members;
create policy "Eigenes Profil ändern" on japi.members
  for update to authenticated
  using (id = (select japi.my_member_id()))
  with check (id = (select japi.my_member_id()) and family_id = (select japi.my_family_id()));
drop policy "Familie verlassen" on japi.members;
create policy "Familie verlassen" on japi.members
  for delete to authenticated using (id = (select japi.my_member_id()));

-- Wer ist in der Familie? (nur mit gültigem Code)
create function japi.family_by_code(p_code text)
returns table (id uuid, display_name text, emoji text)
language plpgsql stable security definer set search_path = ''
as $$
declare fid uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select f.id into fid from japi.families f
  where f.join_code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if fid is null then raise exception 'invalid_code'; end if;
  return query select m.id, m.display_name, m.emoji from japi.members m where m.family_id = fid order by m.created_at;
end
$$;

-- Dieses Gerät mit einer vorhandenen Person verbinden
create function japi.link_device(p_code text, p_member_id uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if japi.my_member_id() is not null then raise exception 'already_member'; end if;
  if not exists (select 1 from japi.family_by_code(p_code) x where x.id = p_member_id) then
    raise exception 'invalid_code';
  end if;
  insert into japi.devices (user_id, member_id) values (auth.uid(), p_member_id);
end
$$;

-- log_task: Person über my_member_id() bestimmen
create or replace function japi.log_task(
  p_task_id uuid, p_source text default 'app', p_choice text default null, p_note text default null
)
returns japi.logs
language plpgsql volatile security definer set search_path = ''
as $$
declare
  me japi.members;
  t  japi.tasks;
  l  japi.logs;
begin
  select * into me from japi.members where id = japi.my_member_id();
  if me.id is null then raise exception 'not_member'; end if;
  select * into t from japi.tasks where id = p_task_id and family_id = me.family_id and not archived;
  if t.id is null then raise exception 'task_not_found'; end if;
  insert into japi.logs (family_id, task_id, member_id, source, choice, note)
  values (me.family_id, t.id, me.id,
          case when p_source = 'nfc' then 'nfc' else 'app' end,
          nullif(trim(p_choice), ''), nullif(trim(p_note), ''))
  returning * into l;
  return l;
end
$$;

-- ================================================================ Benachrichtigungen
create table japi.push_subscriptions (
  endpoint    text primary key check (endpoint like 'https://%' and char_length(endpoint) <= 1000),
  member_id   uuid not null references japi.members(id) on delete cascade,
  p256dh      text not null check (char_length(p256dh) <= 200),
  auth        text not null check (char_length(auth) <= 100),
  created_at  timestamptz not null default now()
);
create index push_member_idx on japi.push_subscriptions (member_id);
alter table japi.push_subscriptions enable row level security; -- nur über Funktionen

alter table japi.logs add column pushed_at timestamptz; -- jeder Eintrag benachrichtigt höchstens einmal

create function japi.save_push(p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare mid uuid := japi.my_member_id();
begin
  if mid is null then raise exception 'not_member'; end if;
  insert into japi.push_subscriptions (endpoint, member_id, p256dh, auth)
  values (p_endpoint, mid, p_p256dh, p_auth)
  on conflict (endpoint) do update set member_id = excluded.member_id, p256dh = excluded.p256dh, auth = excluded.auth;
end
$$;

create function japi.drop_push(p_endpoint text)
returns void
language sql volatile security definer set search_path = ''
as $$
  delete from japi.push_subscriptions s using japi.members m
  where s.endpoint = p_endpoint and m.id = s.member_id and m.family_id = japi.my_family_id()
$$;

-- Alles, was für die Nachricht nötig ist. Nur für eigene, frische Einträge und nur einmal.
create function japi.claim_push(p_log_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  l japi.logs;
  res jsonb;
begin
  update japi.logs set pushed_at = now()
  where id = p_log_id and member_id = japi.my_member_id() and pushed_at is null
    and done_at > now() - interval '10 minutes'
  returning * into l;
  if l.id is null then return null; end if;

  select jsonb_build_object(
    'log_id', l.id, 'done_at', l.done_at, 'choice', l.choice, 'note', l.note,
    'kind', t.kind, 'task', t.name, 'emoji', t.emoji, 'goal', t.times_per_day,
    'dog', f.dog_name, 'who', m.display_name,
    'count', (select count(*) from japi.logs x where x.task_id = t.id and x.done_at <= l.done_at
              and x.done_at >= date_trunc('day', l.done_at at time zone 'Europe/Berlin') at time zone 'Europe/Berlin'),
    'subs', coalesce((select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth))
              from japi.push_subscriptions s join japi.members o on o.id = s.member_id
              where o.family_id = l.family_id and o.id <> l.member_id), '[]'::jsonb))
  into res
  from japi.tasks t, japi.families f, japi.members m
  where t.id = l.task_id and f.id = l.family_id and m.id = l.member_id;
  return res;
end
$$;

-- Niemand ohne Anmeldung, interne Helfer gar nicht von außen
revoke execute on all functions in schema japi from public, anon, authenticated;
grant execute on function
  japi.my_family_id(), japi.my_member_id(), japi.rotate_join_code(),
  japi.create_family(text, text, text, text), japi.join_family(text, text, text),
  japi.family_by_code(text), japi.link_device(text, uuid),
  japi.log_task(uuid, text, text, text),
  japi.save_push(text, text, text), japi.drop_push(text), japi.claim_push(uuid)
to authenticated;

commit;
