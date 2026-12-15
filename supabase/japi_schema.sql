-- Japi komplett im EIGENEN Schema "japi" eines gemeinsamen Supabase-Projekts. Fasst das Schema "public" nicht an.
-- Alles oder nichts (eine Transaktion). Ersetzt nur eine noch LEERE ältere Fassung von "japi".
begin;

do $$
declare n bigint := 0;
begin
  if to_regclass('japi.families') is not null then
    execute 'select count(*) from japi.families' into n;
    if n > 0 then raise exception 'japi enthält schon Daten, Abbruch'; end if;
    drop schema japi cascade;
  end if;
end $$;

create schema japi;
grant usage on schema japi to anon, authenticated, service_role;

-- ######## 0001_family.sql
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
  if exists (select 1 from japi.members where user_id = uid) then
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
  if exists (select 1 from japi.members where user_id = uid) then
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

-- ######## 0002_grants.sql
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

-- ######## 0003_checklist.sql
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

-- ######## 0004_notes_chat.sql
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

-- ######## 0005_alltag.sql
-- Japi Orga · Paket 1: Familie verwalten, Termine, Gewicht, Dienstplan, Futtervorrat, Notfall-Karte, Fotos

-- ================================================================ Familie verwalten
-- Vor dem Beitreten: wer ist schon in der Familie? (nur mit gültigem Code)
create or replace function japi.family_members_by_code(p_code text)
returns table (id uuid, display_name text, emoji text)
language sql stable security definer set search_path = ''
as $$
  select m.id, m.display_name, m.emoji
  from japi.members m
  join japi.families f on f.id = m.family_id
  where f.join_code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'))
  order by m.created_at
$$;
revoke execute on function japi.family_members_by_code(text) from public, anon;
grant  execute on function japi.family_members_by_code(text) to authenticated;

-- „Ich bin schon dabei als …“: dieses Handy übernimmt ein bestehendes Mitglied
create or replace function japi.rejoin_family(p_code text, p_member_id uuid)
returns japi.families
language plpgsql volatile security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  fam japi.families;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if exists (select 1 from japi.members where user_id = uid) then raise exception 'already_member'; end if;

  select * into fam from japi.families
  where join_code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if fam.id is null then raise exception 'invalid_code'; end if;

  update japi.members set user_id = uid where id = p_member_id and family_id = fam.id;
  if not found then raise exception 'member_not_found'; end if;
  return fam;
end
$$;
revoke execute on function japi.rejoin_family(text, uuid) from public, anon;
grant  execute on function japi.rejoin_family(text, uuid) to authenticated;

-- Ein (altes/doppeltes) Mitglied aus der Familie entfernen. Einträge bleiben erhalten.
create or replace function japi.remove_member(p_member_id uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  delete from japi.members where id = p_member_id and family_id = japi.my_family_id();
  if not found then raise exception 'member_not_found'; end if;
end
$$;
revoke execute on function japi.remove_member(uuid) from public, anon;
grant  execute on function japi.remove_member(uuid) to authenticated;

-- ================================================================ Hunde-Infos (Notfall-Karte, Futtervorrat)
alter table japi.families
  add column if not exists dog_info jsonb not null default '{}'::jsonb,
  add column if not exists food_stock_kg numeric(6,2),
  add column if not exists food_daily_g int check (food_daily_g is null or food_daily_g between 0 and 5000),
  add column if not exists food_stock_set_at timestamptz;
grant update (name, dog_name, double_feed_hours, dog_info, food_stock_kg, food_daily_g, food_stock_set_at)
  on japi.families to authenticated;

-- ================================================================ Termine
create table japi.events (
  id           uuid primary key default gen_random_uuid(),
  family_id    uuid not null default japi.my_family_id() references japi.families(id) on delete cascade,
  title        text not null check (char_length(title) between 1 and 80),
  emoji        text not null default '📅' check (char_length(emoji) between 1 and 16),
  due_at       timestamptz not null,
  repeat_days  int check (repeat_days is null or repeat_days between 1 and 730),
  notes        text check (char_length(notes) <= 500),
  done_at      timestamptz,
  created_by   uuid default japi.my_member_id() references japi.members(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index events_family_due_idx on japi.events (family_id, due_at);
create index events_created_by_idx on japi.events (created_by);

-- ================================================================ Gewicht
create table japi.weights (
  id           uuid primary key default gen_random_uuid(),
  family_id    uuid not null default japi.my_family_id() references japi.families(id) on delete cascade,
  kg           numeric(5,2) not null check (kg > 0 and kg < 150),
  measured_on  date not null default current_date,
  member_id    uuid default japi.my_member_id() references japi.members(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index weights_family_idx on japi.weights (family_id, measured_on);
create index weights_member_idx on japi.weights (member_id);

-- ================================================================ Wer ist dran
create table japi.duties (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null default japi.my_family_id() references japi.families(id) on delete cascade,
  task_id     uuid not null references japi.tasks(id) on delete cascade,
  member_id   uuid not null references japi.members(id) on delete cascade,
  weekdays    smallint[] not null default '{1,2,3,4,5,6,7}' check (weekdays <@ '{1,2,3,4,5,6,7}'::smallint[] and cardinality(weekdays) between 1 and 7),
  label       text check (char_length(label) <= 30),
  created_at  timestamptz not null default now()
);
create index duties_family_idx on japi.duties (family_id);
create index duties_task_idx on japi.duties (task_id);
create index duties_member_idx on japi.duties (member_id);

-- ================================================================ Fotos
create table japi.photos (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null default japi.my_family_id() references japi.families(id) on delete cascade,
  path        text not null unique,
  caption     text check (char_length(caption) <= 200),
  member_id   uuid default japi.my_member_id() references japi.members(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index photos_family_idx on japi.photos (family_id, created_at desc);
create index photos_member_idx on japi.photos (member_id);

-- ================================================================ RLS für die neuen Tabellen
do $$
declare t text;
begin
  foreach t in array array['events', 'weights', 'duties', 'photos'] loop
    execute format('alter table japi.%I enable row level security', t);
    execute format('create policy "Familie sieht %1$s" on japi.%1$I for select to authenticated using (family_id = (select japi.my_family_id()))', t);
    execute format('create policy "Familie legt %1$s an" on japi.%1$I for insert to authenticated with check (family_id = (select japi.my_family_id()))', t);
    execute format('create policy "Familie ändert %1$s" on japi.%1$I for update to authenticated using (family_id = (select japi.my_family_id())) with check (family_id = (select japi.my_family_id()))', t);
    execute format('create policy "Familie löscht %1$s" on japi.%1$I for delete to authenticated using (family_id = (select japi.my_family_id()))', t);
    execute format('grant select, delete on japi.%I to authenticated', t);
  end loop;
end $$;

grant insert (title, emoji, due_at, repeat_days, notes) on japi.events to authenticated;
grant update (title, emoji, due_at, repeat_days, notes, done_at) on japi.events to authenticated;
grant insert (kg, measured_on) on japi.weights to authenticated;
grant update (kg, measured_on) on japi.weights to authenticated;
grant insert (task_id, member_id, weekdays, label) on japi.duties to authenticated;
grant update (member_id, weekdays, label) on japi.duties to authenticated;
grant insert (path, caption) on japi.photos to authenticated;
grant update (caption) on japi.photos to authenticated;

-- Dienstplan: Aufgabe und Person müssen zur eigenen Familie gehören
create or replace function japi.check_duty()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from japi.tasks where id = new.task_id and family_id = new.family_id)
     or not exists (select 1 from japi.members where id = new.member_id and family_id = new.family_id) then
    raise exception 'duty_wrong_family';
  end if;
  return new;
end
$$;
revoke execute on function japi.check_duty() from public, anon, authenticated;
create trigger duties_check before insert or update on japi.duties
  for each row execute function japi.check_duty();

-- Fotos: Pfad muss mit der eigenen Familien-ID beginnen
alter table japi.photos add constraint photos_path_family
  check (split_part(path, '/', 1) = family_id::text);

-- ================================================================ Foto-Speicher (privat, nur eigene Familie)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('japi-photos', 'japi-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "Japi: Familie sieht eigene Fotos" on storage.objects
  for select to authenticated
  using (bucket_id = 'japi-photos' and (storage.foldername(name))[1] = (select japi.my_family_id())::text);
create policy "Japi: Familie lädt Fotos hoch" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'japi-photos' and (storage.foldername(name))[1] = (select japi.my_family_id())::text);
create policy "Japi: Familie löscht Fotos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'japi-photos' and (storage.foldername(name))[1] = (select japi.my_family_id())::text);

-- ================================================================ Realtime
alter publication supabase_realtime add table japi.events, japi.weights, japi.duties, japi.photos;

-- ######## 0006_push.sql
-- Japi Orga · Push-Benachrichtigungen (Chat + Erinnerungen)
-- Ablauf: Neue Chat-Nachricht → Trigger ruft die Edge Function "japi-push" (im Dashboard angelegt) auf.
--         Alle 15 Minuten ruft pg_cron dieselbe Funktion auf, die prüft, ob eine Erinnerung fällig ist.
-- Die Edge Function vertraut nur der Datenbank (liest Nachricht/Einträge selbst), nie dem Aufruf.

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

-- ---------------------------------------------------------------- Geräte, die Push bekommen
create table if not exists japi.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null references japi.families(id) on delete cascade,
  member_id   uuid not null references japi.members(id) on delete cascade,
  endpoint    text not null unique check (char_length(endpoint) <= 1000),
  p256dh      text not null check (char_length(p256dh) <= 200),
  auth        text not null check (char_length(auth) <= 100),
  chat        boolean not null default true,
  reminders   boolean not null default true,
  created_at  timestamptz not null default now()
);
create index if not exists push_subscriptions_family_idx on japi.push_subscriptions (family_id);
alter table japi.push_subscriptions enable row level security;

drop policy if exists "Eigene Geräte lesen" on japi.push_subscriptions;
create policy "Eigene Geräte lesen" on japi.push_subscriptions
  for select to authenticated using (member_id = (select japi.my_member_id()));
drop policy if exists "Eigene Geräte löschen" on japi.push_subscriptions;
create policy "Eigene Geräte löschen" on japi.push_subscriptions
  for delete to authenticated using (member_id = (select japi.my_member_id()));
grant select, delete on japi.push_subscriptions to authenticated;

-- Speichern über RPC: dasselbe Handy kann vorher einem anderen (alten) Mitglied gehört haben
create or replace function japi.save_push_subscription(
  p_endpoint text, p_p256dh text, p_auth text, p_chat boolean default true, p_reminders boolean default true
) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare v_member uuid := japi.my_member_id(); v_family uuid := japi.my_family_id();
begin
  if v_member is null then raise exception 'not_member'; end if;
  if p_endpoint !~ '^https://' then raise exception 'invalid_endpoint'; end if;
  insert into japi.push_subscriptions (family_id, member_id, endpoint, p256dh, auth, chat, reminders)
  values (v_family, v_member, p_endpoint, p_p256dh, p_auth, p_chat, p_reminders)
  on conflict (endpoint) do update
    set family_id = excluded.family_id, member_id = excluded.member_id,
        p256dh = excluded.p256dh, auth = excluded.auth,
        chat = excluded.chat, reminders = excluded.reminders;
end $$;
revoke execute on function japi.save_push_subscription(text, text, text, boolean, boolean) from public, anon;
grant execute on function japi.save_push_subscription(text, text, text, boolean, boolean) to authenticated;

-- ---------------------------------------------------------------- Schon verschickte Erinnerungen (gegen Doppelte)
create table if not exists japi.push_sent (
  key      text primary key,
  sent_at  timestamptz not null default now()
);
alter table japi.push_sent enable row level security;
revoke all on japi.push_sent from anon, authenticated;

-- ---------------------------------------------------------------- Aufruf der Edge Function
create or replace function japi.call_push_function(p_body jsonb)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform net.http_post(
    url     := 'https://svfgdiempipstlpkzrdv.supabase.co/functions/v1/japi-push',
    body    := p_body,
    headers := '{"Content-Type": "application/json"}'::jsonb,
    timeout_milliseconds := 8000
  );
end $$;
revoke execute on function japi.call_push_function(jsonb) from public, anon, authenticated;

create or replace function japi.on_message_push()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform japi.call_push_function(jsonb_build_object('message_id', new.id));
  return null;
exception when others then
  return null; -- Chat darf nie an Push scheitern
end $$;
revoke execute on function japi.on_message_push() from public, anon, authenticated;

drop trigger if exists messages_push on japi.messages;
create trigger messages_push after insert on japi.messages
  for each row execute function japi.on_message_push();

-- ---------------------------------------------------------------- Alle 15 Minuten Erinnerungen prüfen
select cron.unschedule('japi-reminders') where exists (select 1 from cron.job where jobname = 'japi-reminders');
select cron.schedule('japi-reminders', '*/15 * * * *', $$ select japi.call_push_function('{"cron": true}'::jsonb) $$);

-- ######## 0007_nfc.sql
-- Japi Orga · NFC-Sticker
-- Sticker-Link: https://japi-orga.vercel.app/n/<nfc_token>/<task_id>
-- Funktioniert auch ohne Anmeldung (iPhone öffnet NFC-Links in Safari, nicht in der installierten App).
-- Wer den Sticker-Code kennt, kann nur für diese Familie Aufgaben eintragen, sonst nichts lesen oder ändern.

alter table japi.families add column if not exists nfc_token text;
update japi.families
  set nfc_token = left(replace(gen_random_uuid()::text, '-', ''), 20)
  where nfc_token is null;
alter table japi.families alter column nfc_token set not null;
alter table japi.families
  alter column nfc_token set default left(replace(gen_random_uuid()::text, '-', ''), 20);
create unique index if not exists families_nfc_token_idx on japi.families (nfc_token);

-- Neuer Code (alte Sticker funktionieren dann nicht mehr)
create or replace function japi.rotate_nfc_token()
returns text
language plpgsql volatile security definer set search_path = ''
as $$
declare v text := left(replace(gen_random_uuid()::text, '-', ''), 20);
begin
  if japi.my_family_id() is null then raise exception 'not_member'; end if;
  update japi.families set nfc_token = v where id = japi.my_family_id();
  return v;
end $$;
revoke execute on function japi.rotate_nfc_token() from public, anon;
grant execute on function japi.rotate_nfc_token() to authenticated;

-- ---------------------------------------------------------------- Infos für den Sticker-Bildschirm
create or replace function japi.nfc_info(p_token text, p_task_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare f japi.families; t japi.tasks;
begin
  select * into f from japi.families where nfc_token = p_token;
  if not found then raise exception 'invalid_token'; end if;
  select * into t from japi.tasks where id = p_task_id and family_id = f.id and not archived;
  if not found then raise exception 'invalid_task'; end if;
  return jsonb_build_object(
    'dog_name', f.dog_name,
    'double_feed_hours', f.double_feed_hours,
    'task', jsonb_build_object('id', t.id, 'kind', t.kind, 'name', t.name, 'emoji', t.emoji, 'times_per_day', t.times_per_day, 'options', to_jsonb(t.options)),
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'display_name', m.display_name, 'emoji', m.emoji, 'user_id_is_me', m.user_id = auth.uid()) order by m.created_at)
                         from japi.members m where m.family_id = f.id), '[]'::jsonb),
    'today', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'member_id', l.member_id, 'done_at', l.done_at, 'choice', l.choice) order by l.done_at desc)
                       from japi.logs l where l.task_id = t.id and l.done_at > now() - interval '24 hours'), '[]'::jsonb)
  );
end $$;
revoke execute on function japi.nfc_info(text, uuid) from public;
grant execute on function japi.nfc_info(text, uuid) to anon, authenticated;

-- ---------------------------------------------------------------- Eintragen per Sticker
create or replace function japi.nfc_log(p_token text, p_task_id uuid, p_member_id uuid, p_choice text default null)
returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare f japi.families; v_id uuid;
begin
  select * into f from japi.families where nfc_token = p_token;
  if not found then raise exception 'invalid_token'; end if;
  if not exists (select 1 from japi.tasks where id = p_task_id and family_id = f.id and not archived) then raise exception 'invalid_task'; end if;
  if not exists (select 1 from japi.members where id = p_member_id and family_id = f.id) then raise exception 'member_not_found'; end if;
  -- Doppelt gescannt? Innerhalb von 60 Sekunden nicht nochmal eintragen.
  select id into v_id from japi.logs
    where task_id = p_task_id and member_id = p_member_id and done_at > now() - interval '60 seconds'
    order by done_at desc limit 1;
  if v_id is not null then return v_id; end if;
  insert into japi.logs (family_id, task_id, member_id, source, choice)
  values (f.id, p_task_id, p_member_id, 'nfc', nullif(left(trim(coalesce(p_choice, '')), 40), ''))
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function japi.nfc_log(text, uuid, uuid, text) from public;
grant execute on function japi.nfc_log(text, uuid, uuid, text) to anon, authenticated;

-- Rückgängig (nur frische NFC-Einträge)
create or replace function japi.nfc_undo(p_token text, p_log_id uuid)
returns void
language sql volatile security definer set search_path = ''
as $$
  delete from japi.logs l
  using japi.families f
  where f.nfc_token = p_token and l.family_id = f.id and l.id = p_log_id
    and l.source = 'nfc' and l.done_at > now() - interval '10 minutes';
$$;
revoke execute on function japi.nfc_undo(text, uuid) from public;
grant execute on function japi.nfc_undo(text, uuid) to anon, authenticated;

-- ######## Push an alle, sobald jemand etwas einträgt (App oder NFC-Sticker)
alter table japi.push_subscriptions add column logs boolean not null default true;
drop function japi.save_push_subscription(text, text, text, boolean, boolean);
create function japi.save_push_subscription(
  p_endpoint text, p_p256dh text, p_auth text, p_chat boolean default true, p_reminders boolean default true, p_logs boolean default true
) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare v_member uuid := japi.my_member_id(); v_family uuid := japi.my_family_id();
begin
  if v_member is null then raise exception 'not_member'; end if;
  if p_endpoint !~ '^https://([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)/' then
    raise exception 'invalid_endpoint';
  end if;
  insert into japi.push_subscriptions (family_id, member_id, endpoint, p256dh, auth, chat, reminders, logs)
  values (v_family, v_member, p_endpoint, p_p256dh, p_auth, p_chat, p_reminders, p_logs)
  on conflict (endpoint) do update
    set family_id = excluded.family_id, member_id = excluded.member_id, p256dh = excluded.p256dh, auth = excluded.auth,
        chat = excluded.chat, reminders = excluded.reminders, logs = excluded.logs;
end $$;

create function japi.on_log_push()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform japi.call_push_function(jsonb_build_object('log_id', new.id));
  return null;
exception when others then
  return null; -- Eintragen darf nie an Push scheitern
end $$;
create trigger logs_push after insert on japi.logs
  for each row execute function japi.on_log_push();

-- ######## Rechte zum Schluss: ohne Anmeldung nur die drei Sticker-Funktionen
revoke execute on all functions in schema japi from public, anon;
grant execute on function japi.nfc_info(text, uuid), japi.nfc_log(text, uuid, uuid, text), japi.nfc_undo(text, uuid) to anon, authenticated;
grant execute on function japi.my_family_id(), japi.my_member_id(), japi.save_push_subscription(text, text, text, boolean, boolean, boolean) to authenticated;
-- Die Edge Function arbeitet mit service_role
grant select, insert, update, delete on all tables in schema japi to service_role;

commit;
