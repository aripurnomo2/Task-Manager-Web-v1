-- Planning: projects, sprint length per track and sprints.

create type public.track as enum ('qa', 'automation');
create type public.length_unit as enum ('days', 'weeks', 'months');

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  name text not null,
  ticket_prefixes text[] not null default '{}',
  tracks public.track[] not null,
  active boolean not null default true,
  constraint projects_name_not_blank check (btrim(name) <> ''),
  constraint projects_has_track check (cardinality(tracks) >= 1)
);

create unique index projects_team_name_key on public.projects (team_id, lower(name));

create table public.team_sprint_settings (
  team_id uuid not null references public.teams (id) on delete cascade,
  track public.track not null,
  length_count integer not null,
  length_unit public.length_unit not null,
  primary key (team_id, track),
  constraint team_sprint_settings_length_range check (
    length_count >= 1 and length_count <= case length_unit
      when 'days' then 60
      when 'weeks' then 26
      when 'months' then 12
    end
  )
);

-- First day of the month holding the most Monday to Friday days in the range; the later month on a tie.
create function public.sprint_capacity_month(p_start date, p_end date)
returns date
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    (
      select d.month_start
      from (
        select (g.day - (extract(day from g.day)::int - 1)) as month_start
        from (select p_start + n as day from generate_series(0, p_end - p_start) as n) g
        where extract(isodow from g.day) <= 5
      ) d
      group by d.month_start
      order by count(*) desc, d.month_start desc
      limit 1
    ),
    p_start - (extract(day from p_start)::int - 1)
  );
$$;

create table public.sprints (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  track public.track not null,
  name text not null,
  start_date date not null,
  end_date date not null,
  default_working_days numeric not null,
  is_active boolean not null default false,
  closed_at timestamptz,
  capacity_month date generated always as (public.sprint_capacity_month(start_date, end_date)) stored,
  constraint sprints_name_not_blank check (btrim(name) <> ''),
  constraint sprints_dates_ordered check (end_date >= start_date),
  constraint sprints_team_track_name_key unique (team_id, track, name)
);

create unique index sprints_one_active_key on public.sprints (team_id, track) where is_active;

-- Through the API the first sprint of a track becomes active, later ones do not.
create function public.set_sprint_initial_active()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    new.is_active := not exists (
      select 1 from public.sprints s where s.team_id = new.team_id and s.track = new.track
    );
  end if;
  return new;
end;
$$;

create trigger sprints_initial_active
  before insert on public.sprints
  for each row execute function public.set_sprint_initial_active();

create function public.sprint_is_open(p_sprint uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select s.closed_at is null from public.sprints s where s.id = p_sprint;
$$;

-- Security definer: is_active has no column grant, so only this function can change it.
create function public.set_active_sprint(p_sprint uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_team uuid;
  v_track public.track;
begin
  select s.team_id, s.track into v_team, v_track from public.sprints s where s.id = p_sprint;
  if v_team is null or not public.is_team_admin(v_team) then
    raise exception 'Only a team admin can change the active sprint.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_team::text || v_track::text, 0));
  update public.sprints set is_active = false
  where team_id = v_team and track = v_track and is_active and id <> p_sprint;
  update public.sprints set is_active = true where id = p_sprint and not is_active;
end;
$$;

-- create_team now also seeds default projects and sprint lengths.
create or replace function public.create_team(p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_team uuid;
  v_name text;
begin
  if auth.uid() is null then
    raise exception 'Sign in to create a team.' using errcode = '42501';
  end if;
  select p.display_name into v_name from public.profiles p where p.id = auth.uid();
  if v_name is null then
    raise exception 'No profile for this account.' using errcode = '42501';
  end if;
  insert into public.teams (name, created_by) values (p_name, auth.uid()) returning id into v_team;
  insert into public.team_members (team_id, profile_id, name, is_admin, is_member)
  values (v_team, auth.uid(), v_name, true, true);
  insert into public.projects (team_id, name, tracks) values
    (v_team, 'General', '{qa}'),
    (v_team, 'Automation Test', '{automation}'),
    (v_team, 'OffDay', '{qa,automation}');
  insert into public.team_sprint_settings (team_id, track, length_count, length_unit) values
    (v_team, 'qa', 1, 'months'),
    (v_team, 'automation', 1, 'weeks');
  return v_team;
end;
$$;

-- Row level security and grants.
alter table public.projects enable row level security;
alter table public.team_sprint_settings enable row level security;
alter table public.sprints enable row level security;

revoke all on public.projects, public.team_sprint_settings, public.sprints from anon, authenticated;
grant select, delete on public.projects, public.sprints to authenticated;
grant select on public.team_sprint_settings to authenticated;
grant insert (team_id, name, ticket_prefixes, tracks, active) on public.projects to authenticated;
grant update (name, ticket_prefixes, tracks, active) on public.projects to authenticated;
grant insert (team_id, track, length_count, length_unit) on public.team_sprint_settings to authenticated;
grant update (length_count, length_unit) on public.team_sprint_settings to authenticated;
grant insert (team_id, track, name, start_date, end_date, default_working_days, closed_at) on public.sprints to authenticated;
grant update (name, start_date, end_date, default_working_days, closed_at) on public.sprints to authenticated;

create policy projects_select on public.projects for select to authenticated
  using (public.is_team_member(team_id));
create policy projects_insert on public.projects for insert to authenticated
  with check (public.is_team_admin(team_id));
create policy projects_update on public.projects for update to authenticated
  using (public.is_team_admin(team_id)) with check (public.is_team_admin(team_id));
create policy projects_delete on public.projects for delete to authenticated
  using (public.is_team_admin(team_id));

create policy team_sprint_settings_select on public.team_sprint_settings for select to authenticated
  using (public.is_team_member(team_id));
create policy team_sprint_settings_insert on public.team_sprint_settings for insert to authenticated
  with check (public.is_team_admin(team_id));
create policy team_sprint_settings_update on public.team_sprint_settings for update to authenticated
  using (public.is_team_admin(team_id)) with check (public.is_team_admin(team_id));

create policy sprints_select on public.sprints for select to authenticated
  using (public.is_team_member(team_id));
create policy sprints_insert on public.sprints for insert to authenticated
  with check (public.is_team_admin(team_id));
create policy sprints_update on public.sprints for update to authenticated
  using (public.is_team_admin(team_id)) with check (public.is_team_admin(team_id));
create policy sprints_delete on public.sprints for delete to authenticated
  using (public.is_team_admin(team_id) and not is_active);

-- Function privileges.
revoke execute on function
  public.sprint_capacity_month(date, date), public.set_sprint_initial_active(),
  public.sprint_is_open(uuid), public.set_active_sprint(uuid), public.create_team(text)
  from public, anon, authenticated;
grant execute on function
  public.sprint_capacity_month(date, date), public.sprint_is_open(uuid),
  public.set_active_sprint(uuid), public.create_team(text)
  to authenticated;
