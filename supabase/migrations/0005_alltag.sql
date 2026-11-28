-- Japi Orga · Paket 1: Familie verwalten, Termine, Gewicht, Dienstplan, Futtervorrat, Notfall-Karte, Fotos

-- ================================================================ Familie verwalten
-- Vor dem Beitreten: wer ist schon in der Familie? (nur mit gültigem Code)
create or replace function public.family_members_by_code(p_code text)
returns table (id uuid, display_name text, emoji text)
language sql stable security definer set search_path = ''
as $$
  select m.id, m.display_name, m.emoji
  from public.members m
  join public.families f on f.id = m.family_id
  where f.join_code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'))
  order by m.created_at
$$;
revoke execute on function public.family_members_by_code(text) from public, anon;
grant  execute on function public.family_members_by_code(text) to authenticated;

-- „Ich bin schon dabei als …“: dieses Handy übernimmt ein bestehendes Mitglied
create or replace function public.rejoin_family(p_code text, p_member_id uuid)
returns public.families
language plpgsql volatile security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  fam public.families;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if exists (select 1 from public.members where user_id = uid) then raise exception 'already_member'; end if;

  select * into fam from public.families
  where join_code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if fam.id is null then raise exception 'invalid_code'; end if;

  update public.members set user_id = uid where id = p_member_id and family_id = fam.id;
  if not found then raise exception 'member_not_found'; end if;
  return fam;
end
$$;
revoke execute on function public.rejoin_family(text, uuid) from public, anon;
grant  execute on function public.rejoin_family(text, uuid) to authenticated;

-- Ein (altes/doppeltes) Mitglied aus der Familie entfernen. Einträge bleiben erhalten.
create or replace function public.remove_member(p_member_id uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  delete from public.members where id = p_member_id and family_id = public.my_family_id();
  if not found then raise exception 'member_not_found'; end if;
end
$$;
revoke execute on function public.remove_member(uuid) from public, anon;
grant  execute on function public.remove_member(uuid) to authenticated;

-- ================================================================ Hunde-Infos (Notfall-Karte, Futtervorrat)
alter table public.families
  add column if not exists dog_info jsonb not null default '{}'::jsonb,
  add column if not exists food_stock_kg numeric(6,2),
  add column if not exists food_daily_g int check (food_daily_g is null or food_daily_g between 0 and 5000),
  add column if not exists food_stock_set_at timestamptz;
grant update (name, dog_name, double_feed_hours, dog_info, food_stock_kg, food_daily_g, food_stock_set_at)
  on public.families to authenticated;

-- ================================================================ Termine
create table public.events (
  id           uuid primary key default gen_random_uuid(),
  family_id    uuid not null default public.my_family_id() references public.families(id) on delete cascade,
  title        text not null check (char_length(title) between 1 and 80),
  emoji        text not null default '📅' check (char_length(emoji) between 1 and 16),
  due_at       timestamptz not null,
  repeat_days  int check (repeat_days is null or repeat_days between 1 and 730),
  notes        text check (char_length(notes) <= 500),
  done_at      timestamptz,
  created_by   uuid default public.my_member_id() references public.members(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index events_family_due_idx on public.events (family_id, due_at);
create index events_created_by_idx on public.events (created_by);

-- ================================================================ Gewicht
create table public.weights (
  id           uuid primary key default gen_random_uuid(),
  family_id    uuid not null default public.my_family_id() references public.families(id) on delete cascade,
  kg           numeric(5,2) not null check (kg > 0 and kg < 150),
  measured_on  date not null default current_date,
  member_id    uuid default public.my_member_id() references public.members(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index weights_family_idx on public.weights (family_id, measured_on);
create index weights_member_idx on public.weights (member_id);

-- ================================================================ Wer ist dran
create table public.duties (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null default public.my_family_id() references public.families(id) on delete cascade,
  task_id     uuid not null references public.tasks(id) on delete cascade,
  member_id   uuid not null references public.members(id) on delete cascade,
  weekdays    smallint[] not null default '{1,2,3,4,5,6,7}' check (weekdays <@ '{1,2,3,4,5,6,7}'::smallint[] and cardinality(weekdays) between 1 and 7),
  label       text check (char_length(label) <= 30),
  created_at  timestamptz not null default now()
);
create index duties_family_idx on public.duties (family_id);
create index duties_task_idx on public.duties (task_id);
create index duties_member_idx on public.duties (member_id);

-- ================================================================ Fotos
create table public.photos (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null default public.my_family_id() references public.families(id) on delete cascade,
  path        text not null unique,
  caption     text check (char_length(caption) <= 200),
  member_id   uuid default public.my_member_id() references public.members(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index photos_family_idx on public.photos (family_id, created_at desc);
create index photos_member_idx on public.photos (member_id);

-- ================================================================ RLS für die neuen Tabellen
do $$
declare t text;
begin
  foreach t in array array['events', 'weights', 'duties', 'photos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "Familie sieht %1$s" on public.%1$I for select to authenticated using (family_id = (select public.my_family_id()))', t);
    execute format('create policy "Familie legt %1$s an" on public.%1$I for insert to authenticated with check (family_id = (select public.my_family_id()))', t);
    execute format('create policy "Familie ändert %1$s" on public.%1$I for update to authenticated using (family_id = (select public.my_family_id())) with check (family_id = (select public.my_family_id()))', t);
    execute format('create policy "Familie löscht %1$s" on public.%1$I for delete to authenticated using (family_id = (select public.my_family_id()))', t);
    execute format('grant select, delete on public.%I to authenticated', t);
  end loop;
end $$;

grant insert (title, emoji, due_at, repeat_days, notes) on public.events to authenticated;
grant update (title, emoji, due_at, repeat_days, notes, done_at) on public.events to authenticated;
grant insert (kg, measured_on) on public.weights to authenticated;
grant update (kg, measured_on) on public.weights to authenticated;
grant insert (task_id, member_id, weekdays, label) on public.duties to authenticated;
grant update (member_id, weekdays, label) on public.duties to authenticated;
grant insert (path, caption) on public.photos to authenticated;
grant update (caption) on public.photos to authenticated;

-- Dienstplan: Aufgabe und Person müssen zur eigenen Familie gehören
create or replace function public.check_duty()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.tasks where id = new.task_id and family_id = new.family_id)
     or not exists (select 1 from public.members where id = new.member_id and family_id = new.family_id) then
    raise exception 'duty_wrong_family';
  end if;
  return new;
end
$$;
revoke execute on function public.check_duty() from public, anon, authenticated;
create trigger duties_check before insert or update on public.duties
  for each row execute function public.check_duty();

-- Fotos: Pfad muss mit der eigenen Familien-ID beginnen
alter table public.photos add constraint photos_path_family
  check (split_part(path, '/', 1) = family_id::text);

-- ================================================================ Foto-Speicher (privat, nur eigene Familie)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "Familie sieht eigene Fotos" on storage.objects
  for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select public.my_family_id())::text);
create policy "Familie lädt Fotos hoch" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select public.my_family_id())::text);
create policy "Familie löscht Fotos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select public.my_family_id())::text);

-- ================================================================ Realtime
alter publication supabase_realtime add table public.events, public.weights, public.duties, public.photos;
