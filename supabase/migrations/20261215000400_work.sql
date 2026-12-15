-- Work: tickets and tasks (work_entries) with ownership and closed-sprint rules.

create type public.environment as enum ('Created', 'Dev', 'Prod');
create type public.priority as enum ('Low', 'Medium', 'High');
create type public.task_status as enum ('To Do', 'In Progress', 'Done', 'Blocked', 'Pending');

create table public.tickets (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  code text not null,
  title text,
  url text,
  created_by uuid references public.team_members (id),
  created_at timestamptz not null default now(),
  constraint tickets_code_not_blank check (btrim(code) <> ''),
  constraint tickets_url_is_link check (url is null or url ~* '^https?://'),
  constraint tickets_team_code_key unique (team_id, code)
);

create table public.work_entries (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  ticket_id uuid references public.tickets (id) on delete restrict,
  sprint_id uuid not null references public.sprints (id) on delete restrict,
  owner_id uuid not null references public.team_members (id),
  track public.track not null,
  project_id uuid references public.projects (id) on delete restrict,
  environment public.environment,
  priority public.priority not null default 'Medium',
  status public.task_status,
  start_date date,
  end_date date,
  est_hours numeric,
  actual_hours numeric,
  links text[] not null default '{}',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index work_entries_team_sprint_idx on public.work_entries (team_id, sprint_id);
create index work_entries_owner_idx on public.work_entries (owner_id);
create index work_entries_ticket_idx on public.work_entries (ticket_id);
create index work_entries_project_idx on public.work_entries (project_id);

-- Data rules. Runs as the caller, so a row of another team is not visible and counts as a mismatch.
create function public.check_work_entry()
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
      if new.project_id is null or new.status is null
         or (not v_off and (new.ticket_id is null or new.environment is null)) then
        raise exception 'Ticket, project, environment and status are required.' using errcode = '23514';
      end if;
    else
      if (old.project_id is not null and new.project_id is null)
         or (old.status is not null and new.status is null)
         or (not v_off and ((old.ticket_id is not null and new.ticket_id is null)
                            or (old.environment is not null and new.environment is null))) then
        raise exception 'A filled ticket, project, environment or status cannot be cleared.' using errcode = '23514';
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

create trigger work_entries_check
  before insert or update on public.work_entries
  for each row execute function public.check_work_entry();

-- Save all on the list: every edit is saved or none is.
create function public.save_inline_edits(p_edits jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  e jsonb;
  v_count integer := 0;
  v_rows integer;
begin
  if p_edits is null or jsonb_typeof(p_edits) <> 'array' then
    raise exception 'The edits must be a list.' using errcode = '23514';
  end if;
  for e in select * from jsonb_array_elements(p_edits) loop
    update public.work_entries w
    set status = (e ->> 'status')::public.task_status,
        actual_hours = (e ->> 'actual_hours')::numeric
    where w.id = (e ->> 'id')::uuid;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      raise exception 'A task could not be saved.' using errcode = '42501';
    end if;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- Row level security and grants.
alter table public.tickets enable row level security;
alter table public.work_entries enable row level security;

revoke all on public.tickets, public.work_entries from anon, authenticated;
grant select, delete on public.tickets, public.work_entries to authenticated;
grant insert (team_id, code, title, url, created_by) on public.tickets to authenticated;
grant update (title, url) on public.tickets to authenticated;
grant insert (team_id, ticket_id, sprint_id, owner_id, track, project_id, environment, priority, status,
  start_date, end_date, est_hours, actual_hours, links, notes) on public.work_entries to authenticated;
grant update (ticket_id, sprint_id, track, project_id, environment, priority, status,
  start_date, end_date, est_hours, actual_hours, links, notes) on public.work_entries to authenticated;

create policy tickets_select on public.tickets for select to authenticated
  using (public.is_team_member(team_id));
create policy tickets_insert on public.tickets for insert to authenticated
  with check (public.is_team_member(team_id) and created_by = public.my_member_id(team_id));
create policy tickets_update on public.tickets for update to authenticated
  using (
    created_by = public.my_member_id(team_id)
    or exists (select 1 from public.work_entries w where w.ticket_id = tickets.id and w.owner_id = public.my_member_id(team_id))
  )
  with check (
    created_by = public.my_member_id(team_id)
    or exists (select 1 from public.work_entries w where w.ticket_id = tickets.id and w.owner_id = public.my_member_id(team_id))
  );
create policy tickets_delete on public.tickets for delete to authenticated
  using (
    created_by = public.my_member_id(team_id)
    or exists (select 1 from public.work_entries w where w.ticket_id = tickets.id and w.owner_id = public.my_member_id(team_id))
  );

create policy work_entries_select on public.work_entries for select to authenticated
  using (public.is_team_member(team_id));
create policy work_entries_insert on public.work_entries for insert to authenticated
  with check (owner_id = public.my_member_id(team_id) and public.can_log_work(team_id) and public.sprint_is_open(sprint_id));
create policy work_entries_update on public.work_entries for update to authenticated
  using (owner_id = public.my_member_id(team_id) and public.can_log_work(team_id) and public.sprint_is_open(sprint_id))
  with check (owner_id = public.my_member_id(team_id) and public.can_log_work(team_id) and public.sprint_is_open(sprint_id));
create policy work_entries_delete on public.work_entries for delete to authenticated
  using (owner_id = public.my_member_id(team_id) and public.can_log_work(team_id) and public.sprint_is_open(sprint_id));

-- Function privileges.
revoke execute on function public.check_work_entry(), public.save_inline_edits(jsonb)
  from public, anon, authenticated;
grant execute on function public.save_inline_edits(jsonb) to authenticated;
