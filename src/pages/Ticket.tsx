import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { friendlyError } from "../lib/errors";
import { uniqueLinks } from "../lib/links";
import type { Track } from "../lib/planning";
import { supabase } from "../lib/supabase";
import { dateRange, hours, hoursOrDash } from "../lib/task-format";
import { getTicket, listOwners, listProjectDetails, type Owner, type ProjectDetail, type Task } from "../lib/work";
import { useSprintChoice } from "../team/SprintChoice";
import { useTeam } from "../team/TeamContext";
import { Button } from "../ui/Button";
import { PageHeader } from "../ui/PageHeader";
import { StateBlock, StateView } from "../ui/StateView";
import { useToast } from "../ui/Toast";
import { useDocumentTitle } from "../ui/useDocumentTitle";
import { TaskForm, taskLabel, type TaskPreset } from "./tasks/TaskForm";
import { EnvCell, LinkChip, Notes, StatusBadge, type TicketFrom } from "./tasks/TaskList";

type TicketData = { id: string; code: string; title: string | null; url: string | null; tasks: Task[] };
type Loaded = { code: string; ticket: TicketData | null; owners: Owner[]; projects: ProjectDetail[] };
type FormState = { key: number; task: Task | null; preset?: TaskPreset };

const TITLES: Record<TicketFrom, string> = { qa: "QA tasks", automation: "Automation", "my-work": "My work", dashboard: "Dashboard" };
const TYPE: Record<Track, string> = { qa: "QA task", automation: "Automation" };
const TRACKS: Track[] = ["qa", "automation"];

const fromState = (state: unknown): TicketFrom | null => {
  const from: unknown = state && typeof state === "object" ? (state as { from?: unknown }).from : undefined;
  return from === "qa" || from === "automation" || from === "my-work" || from === "dashboard" ? from : null;
};
const unique = (list: string[]) => [...new Set(list.filter(Boolean))];

/** Every task but off days, by start date (no start last), then created time. */
function historyOf(tasks: Task[]): Task[] {
  return tasks
    .filter((t) => !t.isOffDay)
    .sort((a, b) => (a.startDate ?? "9").localeCompare(b.startDate ?? "9") || a.createdAt.localeCompare(b.createdAt));
}

/** One ticket: its facts and every task on it across sprints and people. */
export function Ticket() {
  const { code: param = "" } = useParams();
  const { team, profile } = useTeam();
  const { sprints, chosen, reload, error: sprintError, loaded: sprintsLoaded } = useSprintChoice();
  const toast = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const teamId = team.id;

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState<{ code: string; message: string } | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const formSeq = useRef(0);
  const seq = useRef(0);
  const live = useRef(true);
  const shown = useRef<string | null>(null);

  useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);
  // Opened from a scrolled list, the page starts at its top.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [param]);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const [ticket, owners, projects] = await Promise.all([
        getTicket(supabase, teamId, param), listOwners(supabase, teamId), listProjectDetails(supabase, teamId),
      ]);
      if (!live.current || mine !== seq.current) return;
      setLoaded({ code: param, ticket, owners, projects });
      setFailed(null);
      shown.current = param;
    } catch (e) {
      if (!live.current || mine !== seq.current) return;
      // A page already on screen stays and says so; only a first load turns into the error state.
      if (shown.current === param) toast(friendlyError(e));
      else setFailed({ code: param, message: friendlyError(e) });
    }
  }, [teamId, param, toast]);

  useEffect(() => {
    // Deferred a tick so the effect itself does not set state.
    void Promise.resolve().then(load);
  }, [load]);

  // After a save, a delete or a refusal: the ticket, and the sprints (one may have closed) with the sidebar counts.
  const refresh = useCallback(async () => {
    await Promise.all([load(), reload()]);
  }, [load, reload]);

  // A failed sprint reload with sprints already on screen keeps the page and says so in a toast.
  const hasSprints = sprints.length > 0;
  useEffect(() => {
    if (sprintError && hasSprints) toast(sprintError);
  }, [sprintError, hasSprints, toast]);

  const data = loaded?.code === param ? loaded : null;
  const loadError = failed?.code === param ? failed.message : null;
  const ticket = data?.ticket ?? null;
  const history = useMemo(() => historyOf(ticket?.tasks ?? []), [ticket]);
  const newest = useMemo(() => [...history].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null, [history]);
  const found = ticket !== null && history.length > 0;
  const code = found ? ticket.code : param;
  useDocumentTitle(`${code} - ${team.name} - QA Task Manager`);

  const parent: TicketFrom = fromState(location.state) ?? (newest?.track === "automation" ? "automation" : "qa");
  // The Dashboard is the team's index page.
  const parentPath = parent === "dashboard" ? `/t/${teamId}` : `/t/${teamId}/${parent}`;
  // Opened from a list in the app: go back to that very entry, so the list keeps its filters and scroll position.
  const back = () => {
    if (location.state) void navigate(-1);
    else void navigate(parentPath);
  };

  const sprintOf = (t: Task) => sprints.find((s) => s.id === t.sprintId);
  const canEdit = (t: Task) => t.ownerId === team.memberId && team.isMember && sprintOf(t)?.closed === false;
  const addSprint = newest ? chosen(newest.track) : null;
  const canAdd = found && team.isMember && !!addSprint && !addSprint.closed;

  function openNew() {
    if (!ticket || !newest || !addSprint) return;
    setForm({
      key: ++formSeq.current, task: null,
      preset: {
        track: newest.track, ticketCode: ticket.code, title: ticket.title, url: ticket.url, links: newest.links,
        ...(newest.projectId && { projectId: newest.projectId }), ...(newest.priority && { priority: newest.priority }),
        sprintId: addSprint.id, status: "To Do",
      },
    });
  }

  const header = (
    <PageHeader
      back={{ label: TITLES[parent], onClick: back }}
      crumbs={[{ label: team.name, to: `/t/${teamId}` }, { label: TITLES[parent], to: parentPath }, { label: code }]}
      title={found ? <><span className="h-code">{code}</span> {ticket.title ?? <span className="muted">No title</span>}</> : code}
      details={found ? <Facts ticket={ticket} history={history} owners={data?.owners ?? []} /> : undefined}
    />
  );

  let body: ReactNode;
  if (sprintError && !hasSprints) {
    body = <StateView state="error" message={sprintError} onRetry={() => void reload()} />;
  } else if (loadError) {
    body = <StateView state="error" message={loadError} onRetry={() => { setFailed(null); void load(); }} />;
  } else if (!data || !sprintsLoaded) {
    body = <StateView state="loading" />;
  } else if (!found) {
    body = (
      <StateBlock
        title={`Ticket ${param} is not in this team`} body="It may belong to another team, or it was typed wrong."
        action={<Link className="btn" to={`/t/${teamId}/qa`}>Back to QA tasks</Link>}
      />
    );
  } else {
    const mixed = new Set(history.map((t) => t.track)).size > 1;
    const owners = new Map(data.owners.map((o) => [o.memberId, o]));
    body = (
      <section className="section" aria-labelledby="history-head">
        <div className="section-head">
          <h2 id="history-head">History</h2>
          {canAdd && <Button variant="primary" onClick={openNew}>Add new task</Button>}
        </div>
        <p className="section-note">Every task on this ticket across sprints and people, oldest first.</p>
        <div className="table-wrap">
          <table className="stack-table history-table">
            <thead>
              <tr>
                <th scope="col">Sprint</th>
                {mixed && <th scope="col">Type</th>}
                <th scope="col">Person</th><th scope="col">Environment</th><th scope="col">Status</th><th scope="col">Priority</th>
                <th scope="col">Dates</th><th scope="col" className="num">Est / actual (h)</th><th scope="col">Notes</th>
                <th scope="col"><span className="vh">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {history.map((t) => {
                const owner = owners.get(t.ownerId);
                return (
                  <tr key={t.id}>
                    <td data-label="Sprint">{sprintOf(t)?.name ?? ""}</td>
                    {mixed && <td data-label="Type">{TYPE[t.track]}</td>}
                    <td data-label="Person"><span>{owner?.name ?? ""}{owner?.isYou && <> <span className="tag tag-own">You</span></>}</span></td>
                    <td data-label="Environment"><EnvCell env={t.environment} /></td>
                    <td data-label="Status"><StatusBadge status={t.status} /></td>
                    <td data-label="Priority">{t.priority ?? "–"}</td>
                    <td data-label="Dates">{dateRange(t.startDate, t.endDate)}</td>
                    <td data-label="Est / actual (h)" className="num">{hoursOrDash(t.estHours)} / {hoursOrDash(t.actualHours)}</td>
                    <td data-label="Notes" className="notes-cell">{t.notes && <Notes text={t.notes} className="notes" />}</td>
                    <td data-label="">
                      {canEdit(t) && (
                        <Button small aria-label={`Edit ${taskLabel(t)}`} onClick={() => setForm({ key: ++formSeq.current, task: t })}>Edit</Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    );
  }

  return (
    <>
      {header}
      {body}
      {form && data && (
        <TaskForm
          key={form.key} teamId={teamId} me={profile.displayName} projects={data.projects} task={form.task} preset={form.preset}
          onDone={() => { setForm(null); void refresh(); }}
          onCopyAsProd={(preset) => setForm({ key: ++formSeq.current, task: null, preset })}
          onClose={() => setForm(null)} onStale={refresh}
        />
      )}
    </>
  );
}

function Facts({ ticket, history, owners }: { ticket: TicketData; history: Task[]; owners: Owner[] }) {
  const names = new Map(owners.map((o) => [o.memberId, o.name]));
  const people = unique(history.map((t) => names.get(t.ownerId) ?? ""));
  const projects = unique(history.map((t) => t.projectName ?? ""));
  const types = TRACKS.filter((k) => history.some((t) => t.track === k)).map((k) => TYPE[k]);
  const sum = (pick: (t: Task) => number | null) => history.reduce((n, t) => n + (pick(t) ?? 0), 0);
  const links = uniqueLinks([ticket.url, ...history.flatMap((t) => t.links)]);
  return (
    <dl className="head-facts">
      <div><dt>People</dt><dd>{people.join(", ")}</dd></div>
      <div><dt>Project</dt><dd>{projects.join(", ") || "No project"}</dd></div>
      <div><dt>Type</dt><dd>{types.join(", ")}</dd></div>
      <div><dt>Hours</dt><dd>{hours(sum((t) => t.estHours))} est, {hours(sum((t) => t.actualHours))} actual</dd></div>
      {links.length > 0 && <div><dt>Links</dt><dd className="links">{links.map((u) => <LinkChip key={u} url={u} />)}</dd></div>}
    </dl>
  );
}
