-- Team and Sprints pages: task counts, re-invite after removal, and project rules.

-- 1. Task counts per owner, sprint, project and track. The API returns at most 1000 rows,
--    so counts are done here. Runs as the caller: RLS limits it to the caller's teams.
create function public.team_work_counts(p_team uuid)
returns table (owner_id uuid, sprint_id uuid, project_id uuid, track public.track, total bigint, not_done bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select w.owner_id, w.sprint_id, w.project_id, w.track,
         count(*) as total,
         count(*) filter (where w.status is distinct from 'Done'::public.task_status) as not_done
  from public.work_entries w
  where w.team_id = p_team
  group by w.owner_id, w.sprint_id, w.project_id, w.track;
$$;

revoke execute on function public.team_work_counts(uuid) from public, anon, authenticated;
grant execute on function public.team_work_counts(uuid) to authenticated;

-- 2. create_invite: only active members block an invite, so a removed person can be invited again.
create or replace function public.create_invite(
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
    where tm.team_id = p_team and tm.active and lower(u.email) = v_email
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

-- 3. accept_invite: an account with an inactive row in the team gets that row back
--    (with the invite's access) when the invite has no member_id.
create or replace function public.accept_invite(p_code text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv public.team_invites;
  v_member public.team_members;
  v_old public.team_members;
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
  select * into v_old from public.team_members tm
  where tm.team_id = v_inv.team_id and tm.profile_id = auth.uid()
  for update;
  if found and (v_old.active or v_inv.member_id is not null) then
    return 'already_member';
  end if;
  if found then
    update public.team_members
    set active = true, is_admin = v_inv.is_admin, is_member = v_inv.is_member
    where id = v_old.id;
  elsif v_inv.member_id is not null then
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

-- 4. Removing a member cancels their Link email invite.
create function public.cancel_invite_of_removed_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.team_invites i where i.member_id = new.id;
  return new;
end;
$$;

create trigger team_members_cancel_invite
  after update of active on public.team_members
  for each row when (old.active and not new.active)
  execute function public.cancel_invite_of_removed_member();

-- 5. OffDay project: not removable while its team exists, and it keeps both types of work.
create function public.guard_offday_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- When the whole team is deleted, the team row is already gone and the cascade may continue.
  if lower(old.name) = 'offday' and exists (select 1 from public.teams t where t.id = old.team_id) then
    raise exception 'The OffDay project cannot be removed.' using errcode = '23514';
  end if;
  return old;
end;
$$;

create trigger projects_guard_offday_delete
  before delete on public.projects
  for each row execute function public.guard_offday_delete();

create function public.guard_offday_tracks()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if lower(new.name) = 'offday' and not (new.tracks @> array['qa', 'automation']::public.track[]) then
    raise exception 'The OffDay project is used for both QA tasks and automation.' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger projects_guard_offday_tracks
  before update of tracks on public.projects
  for each row execute function public.guard_offday_tracks();

-- 6. A type of work still used by a task cannot be taken off a project.
create function public.guard_project_tracks_in_use()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.work_entries w
    where w.project_id = old.id and w.track = any (old.tracks) and not (w.track = any (new.tracks))
  ) then
    raise exception 'This project still has tasks for that type of work.' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger projects_guard_tracks_in_use
  before update of tracks on public.projects
  for each row execute function public.guard_project_tracks_in_use();

revoke execute on function
  public.cancel_invite_of_removed_member(), public.guard_offday_delete(),
  public.guard_offday_tracks(), public.guard_project_tracks_in_use()
  from public, anon, authenticated;
