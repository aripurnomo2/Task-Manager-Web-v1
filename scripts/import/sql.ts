// Writes the import as one statement. The Supabase CLI runs a single statement per file, and one statement is all or nothing.
import { randomInt } from "node:crypto";
import type { ImportPlan } from "./plan.ts";
import type { Total } from "./proof.ts";

/** Same shape as the codes the app makes for its own invites. */
export function inviteCode(): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  return Array.from({ length: 12 }, () => alphabet[randomInt(alphabet.length)]).join("");
}

/** All values travel as one JSON text, so no value is quoted by hand. Postgres cannot store NUL or half an emoji. */
function json(value: unknown): string {
  return JSON.stringify(value, (_, v) => (typeof v === "string" ? v.replaceAll("\u0000", "").toWellFormed() : v));
}

/** A dollar quote that the text itself does not contain. */
function tag(name: string, text: string): string {
  let n = 0;
  while (text.includes(`$${name}${n}$`)) n++;
  return `$${name}${n}$`;
}

const TASK = `r(n int, member text, track public.track, sprint text, ticket text, project text,
      environment public.environment, priority public.priority, status public.task_status, start date, "end" date, est numeric, actual numeric, links text[], notes text)`;

// Both sides per sprint label and person. Off days are left out, as in the expected totals.
const COMPARISON = `
  expected as (
    select * from jsonb_to_recordset(d -> 'expected') as x(label text, member text, tasks int, est numeric, actual numeric)
  ),
  app as (
    select l.label, m.name as member, count(*)::int as tasks, round(coalesce(sum(w.est_hours), 0), 6) as est, round(coalesce(sum(w.actual_hours), 0), 6) as actual
    from public.work_entries w
    join public.teams t on t.id = w.team_id and t.name = d ->> 'team'
    join public.team_members m on m.id = w.owner_id
    join public.sprints s on s.id = w.sprint_id
    join jsonb_to_recordset(d -> 'sprints') as l(track public.track, name text, label text) on l.track = s.track and l.name = s.name
    left join public.projects p on p.id = w.project_id
    where lower(p.name) is distinct from 'offday'
    group by l.label, m.name
  ),
  compared as (
    select coalesce(e.label, a.label) as sprint, coalesce(e.member, a.member) as person,
      coalesce(e.tasks, 0) as sheet_tasks, coalesce(a.tasks, 0) as app_tasks, coalesce(e.est, 0) as sheet_estimate, coalesce(a.est, 0) as app_estimate,
      coalesce(e.actual, 0) as sheet_actual, coalesce(a.actual, 0) as app_actual,
      (e.tasks, e.est, e.actual) is not distinct from (a.tasks, a.est, a.actual) as ok
    from expected e full join app a on a.label = e.label and a.member = e.member
  )`;

export function importSql(plan: ImportPlan, expected: Total[], o: { teamName: string; adminEmail: string; inviteCode: string }): string {
  const data = json({ team: o.teamName, email: o.adminEmail.trim().toLowerCase(), code: o.inviteCode, expected,
    members: plan.members, projects: plan.projects, sprints: plan.sprints, tickets: plan.tickets, tasks: plan.tasks, capacity: plan.capacity });
  const inner = tag("data", data), outer = tag("import", data);
  return `-- Real team data. Never commit this file.
do ${outer}
declare
  d constant jsonb := ${inner}${data}${inner};
  v_team uuid;
  v_count int;
  v_bad int;
  v_where text;
begin
  if exists (select 1 from public.teams where lower(name) = lower(d ->> 'team')) then
    raise exception 'A team named "%" already exists. Nothing was imported.', d ->> 'team';
  end if;
  insert into public.teams (name) values (d ->> 'team') returning id into v_team;
  insert into public.team_sprint_settings (team_id, track, length_count, length_unit)
  values (v_team, 'qa', 1, 'months'), (v_team, 'automation', 1, 'weeks');

  insert into public.team_members (team_id, name, is_admin, is_member, active)
  select v_team, x.name, x.admin, true, x.active from jsonb_to_recordset(d -> 'members') as x(name text, admin boolean, active boolean);
  insert into public.projects (team_id, name, tracks, ticket_prefixes)
  select v_team, x.name, x.tracks, x.prefixes from jsonb_to_recordset(d -> 'projects') as x(name text, tracks public.track[], prefixes text[]);
  insert into public.sprints (team_id, track, name, start_date, end_date, default_working_days, is_active, closed_at)
  select v_team, x.track, x.name, x.start, x."end", x."workingDays", x.active, case when x.closed then now() end
  from jsonb_to_recordset(d -> 'sprints') as x(track public.track, name text, start date, "end" date, "workingDays" numeric, active boolean, closed boolean);
  insert into public.tickets (team_id, code, title, url, created_by)
  select v_team, x.code, x.title, x.url, m.id
  from jsonb_to_recordset(d -> 'tickets') as x(code text, title text, url text, "createdBy" text)
  join public.team_members m on m.team_id = v_team and m.name = x."createdBy";

  -- One second apart in the order of the sheets, so "Newest added" is the order people typed them in.
  insert into public.work_entries (team_id, ticket_id, sprint_id, owner_id, track, project_id, environment, priority, status,
    start_date, end_date, est_hours, actual_hours, links, notes, created_at, updated_at)
  select v_team, k.id, s.id, m.id, x.track, p.id, x.environment, x.priority, x.status,
    x.start, x."end", x.est, x.actual, x.links, x.notes, x.at, x.at
  from (
    select r.*, now() - make_interval(secs => max(r.n) over () - r.n + 1) as at
    from jsonb_to_recordset(d -> 'tasks') as ${TASK}
  ) x
  join public.team_members m on m.team_id = v_team and m.name = x.member
  join public.sprints s on s.team_id = v_team and s.track = x.track and s.name = x.sprint
  left join public.projects p on p.team_id = v_team and p.name = x.project
  left join public.tickets k on k.team_id = v_team and k.code = x.ticket;

  insert into public.capacity (team_id, month, member_id, working_days, hours_per_day, leave_days)
  select v_team, x.month, m.id, x."workingDays", x."hoursPerDay", x."leaveDays"
  from jsonb_to_recordset(d -> 'capacity') as x(month date, member text, "workingDays" numeric, "hoursPerDay" numeric, "leaveDays" numeric)
  join public.team_members m on m.team_id = v_team and m.name = x.member;
  insert into public.team_invites (team_id, email, code, name, member_id, is_admin, is_member)
  select v_team, d ->> 'email', d ->> 'code', m.name, m.id, true, true from public.team_members m where m.team_id = v_team and m.is_admin;

  with ${COMPARISON.trim()}
  select count(*), count(*) filter (where not ok), string_agg(distinct sprint, ', ') filter (where not ok) into v_count, v_bad, v_where from compared;
  if v_bad > 0 then
    raise exception 'Import cancelled: % of % totals differ (%). Nothing was imported.', v_bad, v_count, v_where;
  end if;

  -- The totals do not see tickets, projects, states, dates, links and notes, so every task is compared as well.
  if exists (
    select r.member, r.track, r.sprint, r.ticket, r.project, r.environment, r.priority, r.status, r.start, r."end", r.est, r.actual, r.links, r.notes
    from jsonb_to_recordset(d -> 'tasks') as ${TASK}
    except all
    select m.name, w.track, s.name, k.code, p.name, w.environment, w.priority, w.status,
      w.start_date, w.end_date, w.est_hours, w.actual_hours, w.links, w.notes
    from public.work_entries w
    join public.team_members m on m.id = w.owner_id
    join public.sprints s on s.id = w.sprint_id
    left join public.projects p on p.id = w.project_id
    left join public.tickets k on k.id = w.ticket_id
    where w.team_id = v_team
  ) or jsonb_array_length(d -> 'tasks') <> (select count(*) from public.work_entries w where w.team_id = v_team)
    or jsonb_array_length(d -> 'tickets') <> (select count(*) from public.tickets k where k.team_id = v_team)
    or jsonb_array_length(d -> 'capacity') <> (select count(*) from public.capacity c where c.team_id = v_team) then
    raise exception 'Import cancelled: some rows did not arrive as planned. Nothing was imported.';
  end if;
end
${outer};
`;
}

/** Reads only. Shows the workbook and the app side by side; meant for the time before people start editing. */
export function proofSql(plan: ImportPlan, expected: Total[], teamName: string): string {
  const data = json({ team: teamName, expected, sprints: plan.sprints });
  const quote = tag("data", data);
  return `-- Real team data. Never commit this file.
with source as (select ${quote}${data}${quote}::jsonb as d),
${COMPARISON.trim().replaceAll("d -> '", "(select d from source) -> '").replaceAll("d ->> '", "(select d from source) ->> '")}
select * from compared order by length(sprint), sprint, person;
`;
}
