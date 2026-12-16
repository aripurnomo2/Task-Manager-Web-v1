import { useEffect, useMemo, type ReactNode } from "react";
import { Link } from "react-router";
import { countable, pct, statusCounts, sprintsInMonth, sumHours, verdict, type Verdict } from "../lib/metrics";
import type { Sprint, Track } from "../lib/planning";
import { loadPrefs } from "../lib/prefs";
import { localToday, monthLabel } from "../lib/sprint-math";
import { plural, hours } from "../lib/task-format";
import { EMPTY_FILTERS, groupByTicket, sortTasks, type ListCtx } from "../lib/task-list";
import type { Task } from "../lib/work";
import { useSprintChoice } from "../team/SprintChoice";
import { useTeam } from "../team/TeamContext";
import { PageHeader } from "../ui/PageHeader";
import { SprintSelect } from "../ui/SprintSelect";
import { StateBlock, StateView } from "../ui/StateView";
import { useToast } from "../ui/Toast";
import { useDocumentTitle } from "../ui/useDocumentTitle";
import { saveFilters } from "./tasks/FilterBar";
import { STATUS_CLASS, StatusBadge, TaskList } from "./tasks/TaskList";
import { NoSprintState, useReturnScroll, useScrollWhenReady, useTaskData } from "./tasks/taskPageParts";
import { useInlineEdits } from "./tasks/useInlineEdits";

const TRACKS: Track[] = ["qa", "automation"];
const COPY: Record<Track, { title: string; sprintLabel: string; noSprint: string }> = {
  qa: { title: "QA tasks", sprintLabel: "Sprint", noSprint: "No sprint yet." },
  automation: { title: "Automation", sprintLabel: "Automation sprint", noSprint: "No automation sprint yet." },
};
const DESCRIPTION = "Progress of the whole team, for each type of work in its own sprint.";
const NO_TASKS: Task[] = [];
const readOnly = () => false;
const noEdit = () => {};

/** The team's first page: one panel per type of work in its chosen sprint, then the tasks that need attention. */
export function Dashboard() {
  const { team } = useTeam();
  const { sprints, reload, error, loaded } = useSprintChoice();
  const toast = useToast();
  useDocumentTitle(`Dashboard - ${team.name} - QA Task Manager`);
  // Back from a ticket page: the page returns to where it was, once its tasks are on screen.
  const returnScroll = useReturnScroll();

  // A failed sprint reload with sprints already on screen keeps the page and says so in a toast.
  const hasSprints = sprints.length > 0;
  useEffect(() => {
    if (error && hasSprints) toast(error);
  }, [error, hasSprints, toast]);

  let body: ReactNode;
  if (error && !hasSprints) body = <StateView state="error" message={error} onRetry={() => void reload()} />;
  else if (!loaded) body = <StateView state="loading" />;
  else if (!hasSprints) body = <NoSprintState track="qa" />;
  else body = <Overview returnScroll={returnScroll} />;

  return (
    <>
      <PageHeader crumbs={[{ label: team.name, to: `/t/${team.id}` }, { label: "Dashboard" }]} title="Dashboard" description={DESCRIPTION} />
      {body}
    </>
  );
}

function Overview({ returnScroll }: { returnScroll: ReturnType<typeof useReturnScroll> }) {
  const { team, profile } = useTeam();
  const { sprints, chosen } = useSprintChoice();
  const qa = chosen("qa");
  const auto = chosen("automation");
  const picked: Record<Track, Sprint | null> = { qa, automation: auto };
  const month = qa?.capacityMonth ?? null;

  // The chosen sprints, plus every automation sprint of the QA task sprint's month, so blocked work outlives its week.
  // useTaskData keys its load on the joined ids, so a new array each render does not reload.
  const monthIds = month ? sprintsInMonth(sprints.filter((s) => s.track === "automation"), month).map((s) => s.id) : [];
  const sprintIds = [...new Set([qa?.id, auto?.id, ...monthIds].filter((id): id is string => !!id))];
  const { data, loadError, refresh, retry } = useTaskData(team.id, { sprintIds });
  useScrollWhenReady(returnScroll, data !== null || loadError !== null);
  // The list is read only here; TaskList still takes an edit state, so it gets one with nothing to edit.
  const edits = useInlineEdits(NO_TASKS, { onSaved: refresh });

  const tasks = useMemo(() => [...new Map((data?.tasks ?? []).map((t) => [t.id, t])).values()], [data]);
  const ofSprint = (track: Track) => tasks.filter((t) => t.track === track && t.sprintId === picked[track]?.id);
  const today = localToday();

  const panels = (
    <div className="panels">
      {TRACKS.map((track) => (
        <WorkPanel key={track} track={track} sprint={picked[track]} tasks={data ? ofSprint(track) : null} today={today} />
      ))}
    </div>
  );

  if (loadError) return <>{panels}<StateView state="error" message={loadError} onRetry={retry} /></>;
  if (!data) return <>{panels}<StateView state="loading" /></>;

  const ctx: ListCtx = {
    myId: team.memberId,
    owners: new Map(data.owners.map((o) => [o.memberId, o])),
    sprintNames: new Map(sprints.map((s) => [s.id, s.name])),
  };
  const attention = sortTasks(countable(tasks).filter((t) => t.status === "Blocked" || t.status === "Pending"), "newest", ctx);
  // Counted in each type's chosen sprint only, so the number on a link is the number of rows it opens.
  const missing = TRACKS
    .map((track) => ({ track, count: countable(ofSprint(track)).filter((t) => t.status === "Done" && t.actualHours === null).length }))
    .filter((m) => m.count > 0);
  const missingTotal = missing.reduce((sum, m) => sum + m.count, 0);
  const scope = qa
    ? `Blocked and pending tasks in the sprints selected above and in every automation sprint of ${monthLabel(qa.capacityMonth)}.`
    : "Blocked and pending tasks in the automation sprint selected above.";

  return (
    <>
      {panels}
      <section className="section">
        <h2>Needs attention</h2>
        <p className="section-note">
          {scope}
          {missingTotal > 0 && (
            <>
              {" "}{plural(missingTotal, "done task has", "done tasks have")} no actual hours yet:{" "}
              {missing.map((m, i) => (
                <span key={m.track}>
                  {i > 0 && ", "}
                  <Link
                    to={`/t/${team.id}/${m.track}`}
                    onClick={() => saveFilters(`qa-filters:${team.id}:${m.track}`, { ...EMPTY_FILTERS, doneNoActual: true })}
                  >
                    {m.count} in {COPY[m.track].title}
                  </Link>
                </span>
              ))}
              .
            </>
          )}
        </p>
        {attention.length === 0 ? (
          <StateBlock title="Nothing blocked or pending" body="No task in these sprints is Blocked or Pending." />
        ) : (
          <TaskList
            sections={[{ blocks: groupByTicket(attention) }]} showOwner owners={ctx.owners} canEdit={readOnly} edits={edits}
            listPref={loadPrefs(profile.id).lists} teamId={team.id} from="dashboard" onEdit={noEdit}
          />
        )}
      </section>
    </>
  );
}

/** One type of work in its chosen sprint. Tasks are null while they load. */
function WorkPanel({ track, sprint, tasks, today }: { track: Track; sprint: Sprint | null; tasks: Task[] | null; today: string }) {
  const { team } = useTeam();
  const copy = COPY[track];
  const head = (
    <div className="panel-head">
      <h2>{copy.title}</h2>
      <SprintSelect track={track} label={copy.sprintLabel} />
    </div>
  );
  if (!sprint) {
    return (
      <section className="panel work-panel" aria-label={copy.title}>
        {head}
        <p className="muted">
          {copy.noSprint}
          {team.isAdmin && <> <Link to={`/t/${team.id}/sprints`}>Create one on Sprints</Link>.</>}
        </p>
      </section>
    );
  }
  const v = tasks ? verdict(sprint, tasks, today) : null;
  return (
    <section className="panel work-panel" aria-label={`${copy.title} in ${sprint.name}`}>
      {head}
      {tasks && v && (
        <>
          <p className={`verdict-word${v.tone ? ` is-${v.tone}` : ""}`}>{v.word}</p>
          <p className="verdict">{v.sentence}</p>
          <Bars v={v} />
          {v.count > 0 && <StatusSummary tasks={tasks} />}
          <div className="panel-foot">
            <span className="hint">{hours(sumHours(tasks, "estHours"))} h estimated, {hours(sumHours(tasks, "actualHours"))} h actual</span>
            <Link to={`/t/${team.id}/${track}`}>Open list</Link>
          </div>
        </>
      )}
    </section>
  );
}

const width = (p: number) => ({ width: `${Math.min(1, p) * 100}%` });

function Bars({ v }: { v: Verdict }) {
  return (
    <div className="bars">
      <div className="bar-row">
        <span className="label">Working days</span>
        <span className="track" role="img" aria-label={`${pct(v.timeP)} of working days used`}><span className="fill-time" style={width(v.timeP)} /></span>
        <span className="value">{Math.min(v.elapsed, v.total)} / {v.total}</span>
      </div>
      <div className="bar-row">
        <span className="label">Tasks done</span>
        <span className="track" role="img" aria-label={`${pct(v.workP)} of tasks done`}><span className="fill-work" style={width(v.workP)} /></span>
        <span className="value">{v.done} / {v.count}</span>
      </div>
    </div>
  );
}

function StatusSummary({ tasks }: { tasks: Task[] }) {
  const counts = statusCounts(tasks);
  const total = counts.reduce((sum, c) => sum + c.count, 0);
  return (
    <>
      <div className="statusbar" role="img" aria-label={counts.map((c) => `${c.status ?? "No status"} ${c.count}`).join(", ")}>
        {counts.map((c) => (
          <span key={c.status ?? "none"} className={`fill-${c.status ? STATUS_CLASS[c.status] : "none"}`} style={width(c.count / total)} />
        ))}
      </div>
      <ul className="legend">
        {counts.map((c) => <li key={c.status ?? "none"}><StatusBadge status={c.status} /> <b>{c.count}</b></li>)}
      </ul>
    </>
  );
}
