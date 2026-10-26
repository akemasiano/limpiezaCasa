begin;

create table if not exists public.user_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  prenom text check (prenom is null or char_length(trim(prenom)) between 1 and 254)
);

insert into public.user_profiles (user_id)
select id from auth.users
on conflict (user_id) do nothing;

alter table public.user_profiles enable row level security;
revoke all privileges on public.user_profiles from public, anon, authenticated;

alter table public.households
  add column if not exists revision bigint not null default 0;

create table if not exists public.completions (
  household_id uuid not null references public.households(id) on delete cascade,
  task_id uuid not null,
  date date not null,
  name text not null check (char_length(trim(name)) between 1 and 100),
  room text not null check (char_length(trim(room)) between 1 and 60),
  frequency_unit text not null check (frequency_unit in ('days', 'weeks', 'months')),
  frequency integer not null,
  duration_minutes integer not null check (duration_minutes between 1 and 1440),
  primary key (household_id, task_id, date),
  check (
    (frequency_unit = 'days' and frequency between 1 and 3650)
    or (frequency_unit = 'weeks' and frequency between 1 and 521)
    or (frequency_unit = 'months' and frequency between 1 and 120)
  )
);

alter table public.completions enable row level security;
alter table public.completions
  add column if not exists completed_by text
    check (completed_by is null or char_length(trim(completed_by)) between 1 and 254);
revoke all privileges on public.completions from anon, authenticated;
grant select on public.completions to authenticated;

drop policy if exists members_read_completions on public.completions;
create policy members_read_completions on public.completions
for select to authenticated using (
  exists (
    select 1 from public.household_members m
    where m.household_id = completions.household_id
      and m.user_id = (select auth.uid())
  )
);

-- All writes use the revision-checked transaction below, never direct REST writes.
revoke insert, update, delete on public.tasks, public.vacations from authenticated;
revoke insert, update, delete on public.households, public.household_members from authenticated;

create or replace function public.casa_read(house uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if auth.uid() is null or not exists (
    select 1 from public.household_members m
    where m.household_id = house and m.user_id = auth.uid()
  ) then
    raise exception 'Household access denied' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'revision', h.revision,
    'prenom', (select p.prenom from public.user_profiles p where p.user_id = auth.uid()),
    'state', jsonb_build_object(
      'version', 1,
      'tasks', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', t.id, 'name', t.name, 'room', t.room,
          'frequency', t.frequency, 'frequencyUnit', t.frequency_unit,
          'durationMinutes', t.duration_minutes,
          'lastDone', t.last_done, 'lastSkipped', t.last_skipped
        ) order by t.id) from public.tasks t where t.household_id = h.id
      ), '[]'::jsonb),
      'vacations', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', v.id, 'start', v.start_date, 'end', v.end_date
        ) order by v.id) from public.vacations v where v.household_id = h.id
      ), '[]'::jsonb),
      'completions', coalesce((
        select jsonb_agg(jsonb_build_object(
          'taskId', c.task_id, 'date', c.date, 'name', c.name, 'room', c.room,
          'frequency', c.frequency, 'frequencyUnit', c.frequency_unit,
          'durationMinutes', c.duration_minutes, 'completedBy', c.completed_by
        ) order by c.task_id, c.date) from public.completions c where c.household_id = h.id
      ), '[]'::jsonb)
    )
  ) into result
  from public.households h where h.id = house;

  if result is null then
    raise exception 'Household access denied' using errcode = '42501';
  end if;
  return result;
end;
$$;

create or replace function public.casa_save(
  house uuid, expected_revision bigint, new_state jsonb
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_revision bigint;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  -- Lock the membership too: revocation and a save cannot pass each other.
  perform 1 from public.household_members m
    where m.household_id = house and m.user_id = auth.uid()
    for share;
  if not found then
    raise exception 'Household access denied' using errcode = '42501';
  end if;

  select h.revision into current_revision from public.households h
    where h.id = house for update;
  if not found then
    raise exception 'Household access denied' using errcode = '42501';
  end if;
  if current_revision <> expected_revision or expected_revision is null then
    raise exception 'Household changed concurrently' using errcode = '40001';
  end if;
  if jsonb_typeof(new_state) is distinct from 'object'
    or new_state->'version' is distinct from '1'::jsonb
    or jsonb_typeof(new_state->'tasks') is distinct from 'array'
    or jsonb_typeof(new_state->'vacations') is distinct from 'array'
    or jsonb_typeof(new_state->'completions') is distinct from 'array'
    or octet_length(new_state::text) > 10485760 then
    raise exception 'Invalid Casa state' using errcode = '22023';
  end if;

  delete from public.completions where household_id = house;
  delete from public.tasks where household_id = house;
  delete from public.vacations where household_id = house;

  insert into public.tasks (
    id, household_id, name, room, frequency, frequency_unit,
    duration_minutes, last_done, last_skipped
  )
  select t.id, house, t.name, t.room, t.frequency, t."frequencyUnit",
    t."durationMinutes", t."lastDone", t."lastSkipped"
  from jsonb_to_recordset(new_state->'tasks') as t(
    id uuid, name text, room text, frequency integer, "frequencyUnit" text,
    "durationMinutes" integer, "lastDone" date, "lastSkipped" date
  );

  insert into public.vacations (id, household_id, start_date, end_date)
  select v.id, house, v.start, v."end"
  from jsonb_to_recordset(new_state->'vacations') as v(
    id uuid, start date, "end" date
  );

  insert into public.completions (
    household_id, task_id, date, name, room, frequency, frequency_unit, duration_minutes, completed_by
  )
  select house, c."taskId", c.date, c.name, c.room, c.frequency,
    c."frequencyUnit", c."durationMinutes", c."completedBy"
  from jsonb_to_recordset(new_state->'completions') as c(
    "taskId" uuid, date date, name text, room text, frequency integer,
    "frequencyUnit" text, "durationMinutes" integer, "completedBy" text
  );

  update public.households set revision = revision + 1 where id = house
    returning revision into current_revision;
  return current_revision;
end;
$$;

revoke all on function public.casa_read(uuid) from public, anon, authenticated;
revoke all on function public.casa_save(uuid, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.casa_read(uuid) to authenticated;
grant execute on function public.casa_save(uuid, bigint, jsonb) to authenticated;

commit;
