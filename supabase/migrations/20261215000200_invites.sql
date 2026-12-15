-- Invites: join a team with a code, or connect an existing member to an account.

create table public.team_invites (
  team_id uuid not null references public.teams (id) on delete cascade,
  email text not null,
  code text not null unique,
  name text not null,
  member_id uuid unique references public.team_members (id) on delete cascade,
  is_admin boolean not null default false,
  is_member boolean not null default true,
  invited_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (team_id, email),
  constraint team_invites_email_lower check (email = lower(email)),
  constraint team_invites_has_access check (is_admin or is_member),
  constraint team_invites_name_not_blank check (btrim(name) <> '')
);

-- Wrong-code attempts per account. Only the functions below touch it.
create table public.invite_attempts (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  attempted_at timestamptz not null default now()
);
create index invite_attempts_profile_idx on public.invite_attempts (profile_id, attempted_at);

alter table public.team_invites enable row level security;
alter table public.invite_attempts enable row level security;

revoke all on public.team_invites, public.invite_attempts from anon, authenticated;
grant select, delete on public.team_invites to authenticated;

create policy team_invites_select on public.team_invites for select to authenticated
  using (public.is_team_admin(team_id));
create policy team_invites_delete on public.team_invites for delete to authenticated
  using (public.is_team_admin(team_id));

-- Internal helpers.
create function public.normalize_invite_code(p_code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g');
$$;

create function public.invite_tries_exhausted()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select count(*) >= 10
  from public.invite_attempts a
  where a.profile_id = auth.uid() and a.attempted_at > now() - interval '1 hour';
$$;

create function public.account_email()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select lower(u.email) from auth.users u where u.id = auth.uid();
$$;

-- Admin creates an invite and gets the code (12 random capitals and digits).
create function public.create_invite(
  p_team uuid,
  p_name text,
  p_email text,
  p_is_admin boolean default false,
  p_is_member boolean default true,
  p_member uuid default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(p_email));
  v_admin boolean := p_is_admin;
  v_member boolean := p_is_member;
  v_code text := '';
  v_bytes bytea := uuid_send(gen_random_uuid());
  v_alphabet constant text := 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  i int;
begin
  if auth.uid() is null or not public.is_team_admin(p_team) then
    raise exception 'Only a team admin can invite.' using errcode = '42501';
  end if;
  if exists (
    select 1
    from public.team_members tm
    join auth.users u on u.id = tm.profile_id
    where tm.team_id = p_team and lower(u.email) = v_email
  ) then
    raise exception 'This email already belongs to a member of the team.' using errcode = '23514';
  end if;
  if p_member is not null then
    select tm.is_admin, tm.is_member into v_admin, v_member
    from public.team_members tm
    where tm.id = p_member and tm.team_id = p_team and tm.profile_id is null;
    if not found then
      raise exception 'The member must be in this team and have no account yet.' using errcode = '23514';
    end if;
  end if;
  if not (coalesce(v_admin, false) or coalesce(v_member, false)) then
    raise exception 'An invite needs the admin or the member access.' using errcode = '23514';
  end if;
  -- uuid bytes 0-5 and 10-15 are fully random (6 and 8 hold version bits).
  for i in 0..11 loop
    v_code := v_code || substr(v_alphabet, 1 + get_byte(v_bytes, case when i < 6 then i else i + 4 end) % 36, 1);
  end loop;
  insert into public.team_invites (team_id, email, code, name, member_id, is_admin, is_member, invited_by)
  values (p_team, v_email, v_code, p_name, p_member, v_admin, v_member, auth.uid());
  return v_code;
end;
$$;

-- Anyone holding a code may see which team and email it is for, also before sign-in.
create function public.view_invite(p_code text)
returns table (team_id uuid, team_name text, email text, is_admin boolean, is_member boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text := public.normalize_invite_code(p_code);
begin
  if auth.uid() is not null and public.invite_tries_exhausted() then
    return;
  end if;
  return query
    select i.team_id, t.name, i.email, i.is_admin, i.is_member
    from public.team_invites i
    join public.teams t on t.id = i.team_id
    where i.code = v_code;
  if not found and auth.uid() is not null then
    insert into public.invite_attempts (profile_id) values (auth.uid());
  end if;
end;
$$;

create function public.accept_invite(p_code text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.team_invites;
  v_member public.team_members;
begin
  if auth.uid() is null then
    raise exception 'Sign in to accept an invite.' using errcode = '42501';
  end if;
  if public.invite_tries_exhausted() then
    return 'too_many_attempts';
  end if;
  select * into v_inv from public.team_invites i
  where i.code = public.normalize_invite_code(p_code)
  for update;
  if not found then
    insert into public.invite_attempts (profile_id) values (auth.uid());
    return 'not_found';
  end if;
  if v_inv.email is distinct from public.account_email() then
    return 'wrong_email';
  end if;
  if exists (
    select 1 from public.team_members tm
    where tm.team_id = v_inv.team_id and tm.profile_id = auth.uid()
  ) then
    return 'already_member';
  end if;
  if v_inv.member_id is not null then
    select * into v_member from public.team_members tm where tm.id = v_inv.member_id for update;
    if v_member.profile_id is not null then
      return 'member_linked';
    end if;
    update public.team_members set profile_id = auth.uid() where id = v_inv.member_id;
  else
    insert into public.team_members (team_id, profile_id, name, is_admin, is_member)
    values (v_inv.team_id, auth.uid(), v_inv.name, v_inv.is_admin, v_inv.is_member);
  end if;
  delete from public.team_invites i where i.team_id = v_inv.team_id and i.email = v_inv.email;
  return 'joined';
end;
$$;

create function public.decline_invite(p_code text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.team_invites;
begin
  if auth.uid() is null then
    raise exception 'Sign in to decline an invite.' using errcode = '42501';
  end if;
  if public.invite_tries_exhausted() then
    return 'too_many_attempts';
  end if;
  select * into v_inv from public.team_invites i
  where i.code = public.normalize_invite_code(p_code)
  for update;
  if not found then
    insert into public.invite_attempts (profile_id) values (auth.uid());
    return 'not_found';
  end if;
  if v_inv.email is distinct from public.account_email() then
    return 'wrong_email';
  end if;
  delete from public.team_invites i where i.team_id = v_inv.team_id and i.email = v_inv.email;
  return 'declined';
end;
$$;

revoke execute on function
  public.normalize_invite_code(text), public.invite_tries_exhausted(), public.account_email(),
  public.create_invite(uuid, text, text, boolean, boolean, uuid), public.view_invite(text),
  public.accept_invite(text), public.decline_invite(text)
  from public, anon, authenticated;
grant execute on function
  public.create_invite(uuid, text, text, boolean, boolean, uuid),
  public.accept_invite(text), public.decline_invite(text)
  to authenticated;
grant execute on function public.view_invite(text) to anon, authenticated;
