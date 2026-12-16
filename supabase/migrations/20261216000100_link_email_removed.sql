-- Link email: refuse an email whose account was removed from the team.
-- accept_invite answers already_member for such an account when the invite has a member_id,
-- so the invite could never be used. Inviting the email again without a link brings back
-- the old row and its tasks instead.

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
    where tm.id = p_member and tm.team_id = p_team and tm.profile_id is null and tm.active;
    if not found then
      raise exception 'The member must be in this team and have no account yet.' using errcode = '23514';
    end if;
    if exists (
      select 1
      from public.team_members tm
      join auth.users u on u.id = tm.profile_id
      where tm.team_id = p_team and not tm.active and lower(u.email) = v_email
    ) then
      raise exception 'This email belongs to someone who was removed from the team. Invite them again with Invite someone.' using errcode = '23514';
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
