-- Imported rows may have no priority. Old data has rows where it is empty, and Medium would be a guess.
-- People still have to choose one: the check below covers it like project and status.
alter table public.work_entries alter column priority drop not null;

create or replace function public.check_work_entry()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_found boolean;
  v_team uuid;
  v_track public.track;
  v_tracks public.track[];
  v_name text;
  v_active boolean;
  v_off boolean := false;
  v_link text;
  v_person boolean := auth.uid() is not null;
  v_insert boolean := tg_op = 'INSERT';
begin
  -- 0. A person may only write own tasks. Said first so a denial is not reported as a data error.
  if v_person and not (new.owner_id is not distinct from public.my_member_id(new.team_id)
                       and public.can_log_work(new.team_id)) then
    raise exception 'You cannot log work for this team or for this person.' using errcode = '42501';
  end if;

  -- 1. References belong to the same team and fit the type of work.
  if v_insert or new.sprint_id is distinct from old.sprint_id or new.track is distinct from old.track then
    select s.team_id, s.track into v_team, v_track from public.sprints s where s.id = new.sprint_id;
    if v_team is distinct from new.team_id or v_track is distinct from new.track then
      raise exception 'The sprint must belong to the same team and have the same track as the task.' using errcode = '23514';
    end if;
  end if;
  if v_insert or new.owner_id is distinct from old.owner_id then
    select m.team_id into v_team from public.team_members m where m.id = new.owner_id;
    if v_team is distinct from new.team_id then
      raise exception 'The owner must belong to the same team as the task.' using errcode = '23514';
    end if;
  end if;
  if new.ticket_id is not null and (v_insert or new.ticket_id is distinct from old.ticket_id) then
    select t.team_id into v_team from public.tickets t where t.id = new.ticket_id;
    if v_team is distinct from new.team_id then
      raise exception 'The ticket must belong to the same team as the task.' using errcode = '23514';
    end if;
  end if;
  if new.project_id is not null then
    select true, p.team_id, p.tracks, p.name, p.active into v_found, v_team, v_tracks, v_name, v_active
    from public.projects p where p.id = new.project_id;
    if v_found is not true or v_team is distinct from new.team_id then
      raise exception 'The project must belong to the same team as the task.' using errcode = '23514';
    end if;
    if v_insert or new.project_id is distinct from old.project_id or new.track is distinct from old.track then
      if not (new.track = any (v_tracks)) then
        raise exception 'The project does not allow this track.' using errcode = '23514';
      end if;
    end if;
    v_off := lower(v_name) = 'offday';
    if v_person and (v_insert or new.project_id is distinct from old.project_id) and not v_active then
      raise exception 'The project is not active.' using errcode = '23514';
    end if;
  end if;

  -- 2. An off day has no ticket and no hours.
  if v_off then
    if new.ticket_id is not null then
      raise exception 'An off day has no ticket.' using errcode = '23514';
    end if;
    if coalesce(new.est_hours, 0) <> 0 or coalesce(new.actual_hours, 0) <> 0 then
      raise exception 'An off day has no hours.' using errcode = '23514';
    end if;
  end if;

  -- 3. Dates, hours and links.
  if new.end_date < new.start_date then
    raise exception 'The end date is before the start date.' using errcode = '23514';
  end if;
  if new.est_hours < 0 or new.actual_hours < 0 then
    raise exception 'Hours cannot be negative.' using errcode = '23514';
  end if;
  foreach v_link in array new.links loop
    if v_link is null or v_link !~* '^https?://' then
      raise exception 'Every link must start with http:// or https://.' using errcode = '23514';
    end if;
  end loop;

  -- 4. Required columns, for people only (import scripts have no auth.uid()).
  if v_person then
    if v_insert then
      if new.project_id is null or new.status is null or new.priority is null
         or (not v_off and (new.ticket_id is null or new.environment is null)) then
        raise exception 'Ticket, project, environment, priority and status are required.' using errcode = '23514';
      end if;
    else
      if (old.project_id is not null and new.project_id is null)
         or (old.status is not null and new.status is null)
         or (old.priority is not null and new.priority is null)
         or (not v_off and ((old.ticket_id is not null and new.ticket_id is null)
                            or (old.environment is not null and new.environment is null))) then
        raise exception 'A filled ticket, project, environment, priority or status cannot be cleared.' using errcode = '23514';
      end if;
    end if;
  end if;

  -- 5. Last change time.
  if tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;
  return new;
end;
$$;
