-- Task pages: save a task and its ticket in one call.
-- The ticket is found or created by code without letter case, so two people adding the same
-- new ticket at once end up on one ticket, and a refused task leaves no ticket behind.
create function public.save_task(p_team uuid, p_id uuid, p_task jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_code text := nullif(btrim(p_task ->> 'ticket_code'), '');
  v_title text := p_task ->> 'title';
  v_url text := p_task ->> 'url';
  v_me uuid := public.my_member_id(p_team);
  v_ticket uuid;
  v_old_ticket uuid;
  v_old_code text;
  v_id uuid;
  v_rows integer;
begin
  if p_id is not null then
    select w.ticket_id, t.code into v_old_ticket, v_old_code
    from public.work_entries w left join public.tickets t on t.id = w.ticket_id
    where w.id = p_id and w.team_id = p_team;
    if v_old_ticket is not null and lower(v_old_code) is distinct from lower(v_code) then
      raise exception 'A saved task keeps its ticket.' using errcode = '23514';
    end if;
  end if;

  if v_code is not null then
    insert into public.tickets (team_id, code, title, url, created_by)
    values (p_team, v_code, v_title, v_url, v_me)
    on conflict (team_id, lower(code)) do nothing;
    select t.id into v_ticket from public.tickets t where t.team_id = p_team and lower(t.code) = lower(v_code);
  end if;

  if p_id is null then
    insert into public.work_entries (team_id, ticket_id, sprint_id, owner_id, track, project_id, environment,
      priority, status, start_date, end_date, est_hours, actual_hours, links, notes)
    values (p_team, v_ticket, (p_task ->> 'sprint_id')::uuid, v_me, (p_task ->> 'track')::public.track,
      (p_task ->> 'project_id')::uuid, (p_task ->> 'environment')::public.environment,
      coalesce((p_task ->> 'priority')::public.priority, 'Medium'), (p_task ->> 'status')::public.task_status,
      (p_task ->> 'start_date')::date, (p_task ->> 'end_date')::date,
      (p_task ->> 'est_hours')::numeric, (p_task ->> 'actual_hours')::numeric,
      coalesce(array(select jsonb_array_elements_text(p_task -> 'links')), '{}'), p_task ->> 'notes')
    returning id into v_id;
  else
    update public.work_entries w
    set ticket_id = v_ticket,
        sprint_id = (p_task ->> 'sprint_id')::uuid,
        track = (p_task ->> 'track')::public.track,
        project_id = (p_task ->> 'project_id')::uuid,
        environment = (p_task ->> 'environment')::public.environment,
        priority = coalesce((p_task ->> 'priority')::public.priority, 'Medium'),
        status = (p_task ->> 'status')::public.task_status,
        start_date = (p_task ->> 'start_date')::date,
        end_date = (p_task ->> 'end_date')::date,
        est_hours = (p_task ->> 'est_hours')::numeric,
        actual_hours = (p_task ->> 'actual_hours')::numeric,
        links = coalesce(array(select jsonb_array_elements_text(p_task -> 'links')), '{}'),
        notes = p_task ->> 'notes'
    where w.id = p_id and w.team_id = p_team;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      raise exception 'A task could not be saved.' using errcode = '42501';
    end if;
    v_id := p_id;
  end if;

  if v_ticket is not null then
    update public.tickets t set title = v_title, url = v_url
    where t.id = v_ticket and (t.title is distinct from v_title or t.url is distinct from v_url);
  end if;
  return v_id;
end;
$$;

revoke execute on function public.save_task(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_task(uuid, uuid, jsonb) to authenticated;
