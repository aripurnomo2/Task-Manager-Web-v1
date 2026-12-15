-- Identity: profiles, teams, team_members, access helpers and create_team.

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null,
  email text not null unique,
  constraint profiles_email_lower check (email = lower(email))
);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint teams_name_not_blank check (btrim(name) <> '')
);

create table public.team_members (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  profile_id uuid references public.profiles (id) on delete restrict,
  name text not null,
  is_admin boolean not null default false,
  is_member boolean not null default true,
  active boolean not null default true,
  constraint team_members_team_profile_key unique (team_id, profile_id),
  constraint team_members_has_access check (is_admin or is_member)
);

create index team_members_profile_idx on public.team_members (profile_id) where active;

-- Profile for every new account.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, email)
  values (
    new.id,
    coalesce(nullif(btrim(new.raw_user_meta_data ->> 'name'), ''), split_part(new.email, '@', 1)),
    lower(new.email)
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Access helpers. They read team_members as the owner, so policies do not recurse.
create function public.is_team_member(p_team uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.team_members tm
    where tm.team_id = p_team and tm.profile_id = auth.uid() and tm.active
  );
$$;

create function public.is_team_admin(p_team uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.team_members tm
    where tm.team_id = p_team and tm.profile_id = auth.uid() and tm.active and tm.is_admin
  );
$$;

create function public.can_log_work(p_team uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.team_members tm
    where tm.team_id = p_team and tm.profile_id = auth.uid() and tm.active and tm.is_member
  );
$$;

create function public.my_member_id(p_team uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select tm.id from public.team_members tm
  where tm.team_id = p_team and tm.profile_id = auth.uid() and tm.active;
$$;

-- True when the caller and p_profile are both in one team (the caller active).
create function public.shares_team_with(p_profile uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.team_members me
    join public.team_members other on other.team_id = me.team_id
    where me.profile_id = auth.uid() and me.active and other.profile_id = p_profile
  );
$$;

create function public.create_team(p_name text)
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
  return v_team;
end;
$$;

-- A team always keeps at least one active admin.
create function public.enforce_team_has_admin()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.is_admin and old.active and not (new.is_admin and new.active) then
    perform pg_advisory_xact_lock(hashtextextended(old.team_id::text, 0));
    if not exists (
      select 1 from public.team_members tm
      where tm.team_id = old.team_id and tm.id <> old.id and tm.is_admin and tm.active
        -- Through the API an admin without an account cannot manage anything, so it does not count.
        and (auth.uid() is null or tm.profile_id is not null)
    ) then
      raise exception 'A team needs at least one admin.' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger team_members_keep_admin
  before update on public.team_members
  for each row execute function public.enforce_team_has_admin();

-- Row level security and grants.
alter table public.profiles enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;

revoke all on public.profiles, public.teams, public.team_members from anon, authenticated;
grant select on public.profiles, public.teams, public.team_members to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant update (name) on public.teams to authenticated;
grant update (name, is_admin, is_member, active) on public.team_members to authenticated;

create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.shares_team_with(id));
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy teams_select on public.teams for select to authenticated
  using (public.is_team_member(id));
create policy teams_update on public.teams for update to authenticated
  using (public.is_team_admin(id)) with check (public.is_team_admin(id));

create policy team_members_select on public.team_members for select to authenticated
  using (public.is_team_member(team_id));
create policy team_members_update on public.team_members for update to authenticated
  using (public.is_team_admin(team_id)) with check (public.is_team_admin(team_id));

-- Function privileges: nothing for public, explicit grants only.
revoke execute on function
  public.handle_new_user(), public.enforce_team_has_admin(),
  public.is_team_member(uuid), public.is_team_admin(uuid), public.can_log_work(uuid),
  public.my_member_id(uuid), public.shares_team_with(uuid), public.create_team(text)
  from public, anon, authenticated;
grant execute on function
  public.is_team_member(uuid), public.is_team_admin(uuid), public.can_log_work(uuid),
  public.my_member_id(uuid), public.shares_team_with(uuid), public.create_team(text)
  to authenticated;
