-- Capacity: hours available per person per month, shared by QA task and Automation.

create table public.capacity (
  team_id uuid not null references public.teams (id) on delete cascade,
  month date not null,
  member_id uuid not null references public.team_members (id),
  working_days numeric not null,
  hours_per_day numeric not null,
  leave_days numeric not null default 0,
  primary key (team_id, month, member_id),
  constraint capacity_month_is_first_day check (month = date_trunc('month', month)::date),
  -- "< 'Infinity'" also rejects NaN, which sorts above every number.
  constraint capacity_working_days_valid check (working_days >= 0 and working_days < 'Infinity'::numeric),
  constraint capacity_hours_per_day_valid check (hours_per_day >= 0 and hours_per_day < 'Infinity'::numeric),
  constraint capacity_leave_days_valid check (leave_days >= 0 and leave_days < 'Infinity'::numeric),
  constraint capacity_leave_within_working check (leave_days <= working_days)
);

create index capacity_member_idx on public.capacity (member_id);

-- Security definer: reads sprints of the team without needing the caller to see them.
-- A month is read only when the team has sprints in it and all of them are closed.
create function public.capacity_month_open(p_team uuid, p_month date)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(bool_or(s.closed_at is null), true)
  from public.sprints s
  where s.team_id = p_team and s.capacity_month = p_month;
$$;

alter table public.capacity enable row level security;

revoke all on public.capacity from anon, authenticated;
grant select on public.capacity to authenticated;
grant insert (team_id, month, member_id, working_days, hours_per_day, leave_days) on public.capacity to authenticated;
grant update (working_days, hours_per_day, leave_days) on public.capacity to authenticated;

create policy capacity_select on public.capacity for select to authenticated
  using (public.is_team_member(team_id));
create policy capacity_insert on public.capacity for insert to authenticated
  with check (member_id = public.my_member_id(team_id) and public.can_log_work(team_id) and public.capacity_month_open(team_id, month));
create policy capacity_update on public.capacity for update to authenticated
  using (member_id = public.my_member_id(team_id) and public.can_log_work(team_id) and public.capacity_month_open(team_id, month))
  with check (member_id = public.my_member_id(team_id) and public.can_log_work(team_id) and public.capacity_month_open(team_id, month));

revoke execute on function public.capacity_month_open(uuid, date) from public, anon, authenticated;
grant execute on function public.capacity_month_open(uuid, date) to authenticated;
