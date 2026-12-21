import { useEffect, useRef, useState, type ReactNode } from "react";
import { UserError, friendlyError } from "../../lib/errors";
import { uniqueLinks } from "../../lib/links";
import type { Track } from "../../lib/planning";
import { supabase } from "../../lib/supabase";
import { plural, sprintLabel } from "../../lib/task-format";
import {
  ENVS, PRIORITIES, STATUSES, deleteTask, saveTask, ticketPrefill,
  type Env, type Priority, type ProjectDetail, type Status, type Task, type TaskInput, type TicketPrefill,
} from "../../lib/work";
import { fmtDate } from "../../lib/sprint-math";
import { useSprintChoice } from "../../team/SprintChoice";
import { useConfirm } from "../../ui/ConfirmDialog";
import { TextField } from "../../ui/Field";
import { FormDialog } from "../../ui/FormDialog";
import { Button } from "../../ui/Button";
import { useToast } from "../../ui/Toast";
import { useUnsavedChanges } from "../../ui/unsaved";

export type TaskPreset = Partial<Pick<TaskInput, "ticketCode" | "title" | "url" | "links" | "projectId" | "priority" | "estHours" | "environment" | "status" | "sprintId">> & { track: Track };

type Props = {
  teamId: string;
  /** Display name of the signed-in member. */
  me: string;
  projects: ProjectDetail[];
  /** Null opens a new task. */
  task: Task | null;
  /** A new task from a ticket page or Copy as Prod task. */
  preset?: TaskPreset;
  onDone: (result: { kind: "added" | "saved" | "deleted"; sprintId: string; track: Track }) => void;
  onCopyAsProd: (preset: TaskPreset) => void;
  onClose: () => void;
  /** Called after a refusal because the data changed underneath, to reload it while the form stays open. */
  onStale: () => Promise<void>;
};

type Values = {
  track: Track; ticket: string; title: string; url: string; links: string; projectId: string;
  env: Env | ""; status: Status | ""; priority: Priority | ""; start: string; end: string; est: string; actual: string; notes: string; sprintId: string;
};
type Field = "ticket" | "project" | "env" | "status" | "priority" | "sprint" | "url" | "links" | "end" | "est" | "actual";
// preset: the lookup of a ticket preset by the ticket page, whose preset values were kept.
type Lookup = { known: number; preset: boolean } | "new" | null;

const IDS: Record<Field, string> = {
  ticket: "task-ticket", project: "task-project", env: "task-env", status: "task-status", priority: "task-priority", sprint: "task-sprint",
  url: "task-url", links: "task-links", end: "task-end", est: "task-est", actual: "task-actual",
};
const FOLD_FIELDS: Field[] = ["sprint", "url", "links"];
const TRACK_LABEL: Record<Track, string> = { qa: "QA task", automation: "Automation" };
const HINT_DEFAULT = "Type a known ticket to fill in its title, link and project.";
const isUrl = (s: string) => /^https?:\/\/\S+$/i.test(s);
const num = (v: number | null) => (v === null ? "" : String(v));
const isOff = (p: ProjectDetail | undefined) => (p?.name ?? "").toLowerCase() === "offday";

export function taskLabel(t: { isOffDay: boolean; ticketCode: string | null; environment: Env | null; startDate: string | null }): string {
  if (t.isOffDay) return `Off day${t.startDate ? ` ${fmtDate(t.startDate)}` : ""}`;
  if (!t.ticketCode) return "task without a ticket";
  return `${t.ticketCode} ${t.environment ?? ""}`.trim();
}

function Select({ id, label, value, onChange, invalid, className, children }: {
  id: string; label: string; value: string; onChange: (v: string) => void; invalid?: boolean; className?: string; children: ReactNode;
}) {
  return (
    <div className={`field${className ? ` ${className}` : ""}`}>
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} aria-invalid={invalid || undefined} onChange={(e) => onChange(e.target.value)}>{children}</select>
    </div>
  );
}

function Area({ id, label, value, rows, placeholder, hint, invalid, onChange }: {
  id: string; label: string; value: string; rows: number; placeholder?: string; hint?: string; invalid?: boolean; onChange: (v: string) => void;
}) {
  return (
    <div className="field span-4">
      <label htmlFor={id}>{label}</label>
      <textarea id={id} rows={rows} value={value} placeholder={placeholder} aria-invalid={invalid || undefined} aria-describedby={hint ? `${id}-hint` : undefined} onChange={(e) => onChange(e.target.value)} />
      {hint && <span className="hint" id={`${id}-hint`}>{hint}</span>}
    </div>
  );
}

export function TaskForm({ teamId, me, projects, task, preset, onDone, onCopyAsProd, onClose, onStale }: Props) {
  const { sprints, chosen } = useSprintChoice();
  const toast = useToast();
  const confirm = useConfirm();

  const projectsFor = (t: Track): ProjectDetail[] => {
    const list = projects.filter((p) => p.active && p.tracks.includes(t));
    const saved = task && task.track === t && task.projectId ? projects.find((p) => p.id === task.projectId) : undefined;
    return saved && !list.includes(saved) ? [...list, saved] : list;
  };
  const sprintsFor = (t: Track) => {
    const list = sprints.filter((s) => s.track === t && !s.closed);
    const own = task && task.track === t ? sprints.find((s) => s.id === task.sprintId) : undefined;
    return own && !list.includes(own) ? [...list, own] : list;
  };
  const defaultSprint = (t: Track): string => {
    const open = sprintsFor(t);
    const pick = chosen(t);
    return (pick && open.some((s) => s.id === pick.id) ? pick.id : open[0]?.id) ?? "";
  };

  const [init] = useState<Values>(() => {
    if (task) {
      return {
        track: task.track, ticket: task.ticketCode ?? "", title: task.ticketTitle ?? "", url: task.ticketUrl ?? "", links: task.links.join("\n"),
        projectId: task.projectId ?? "", env: task.environment ?? (task.isOffDay ? "Dev" : ""), status: task.status ?? "", priority: task.priority ?? "",
        start: task.startDate ?? "", end: task.endDate ?? "", est: num(task.estHours), actual: num(task.actualHours), notes: task.notes ?? "", sprintId: task.sprintId,
      };
    }
    const track = preset?.track ?? "qa";
    const projectId = preset?.projectId ?? (track === "automation" ? projectsFor(track).find((p) => p.name === "Automation Test")?.id : undefined) ?? "";
    const wanted = preset?.sprintId;
    return {
      track, ticket: preset?.ticketCode ?? "", title: preset?.title ?? "", url: preset?.url ?? "", links: (preset?.links ?? []).join("\n"), projectId,
      env: preset?.environment ?? "Dev", status: preset?.status ?? "To Do", priority: preset?.priority ?? "Medium", start: "", end: "",
      est: num(preset?.estHours ?? null), actual: "", notes: "", sprintId: wanted && sprintsFor(track).some((s) => s.id === wanted) ? wanted : defaultSprint(track),
    };
  });
  const [v, setV] = useState<Values>(init);
  const cur = useRef(v);
  useEffect(() => {
    cur.current = v;
  });
  const set = (patch: Partial<Values>) => setV((p) => ({ ...p, ...patch }));

  const [lookup, setLookup] = useState<Lookup>(null);
  const [foldOpen, setFoldOpen] = useState(false);
  const [error, setError] = useState("");
  const [invalid, setInvalid] = useState<Partial<Record<Field, true>>>({});
  const [focus, setFocus] = useState<{ id: string } | null>(null);
  const [pending, setPendingState] = useState(false);
  // The browser takes the focus from a field that gets locked; it goes back there when the form unlocks after a failure.
  const focusBack = useRef<Element | null>(null);
  const setPending = (on: boolean) => {
    if (on) focusBack.current = document.activeElement;
    setPendingState(on);
  };
  const lock = useRef(false);
  const seq = useRef(0);
  // A ticket preset by the ticket page is looked up once on open, so the hint names it; the preset type and project stay.
  const presetTicket = !task && preset?.ticketCode ? preset.ticketCode.trim() : "";
  const looked = useRef(presetTicket ? "" : init.ticket.trim());
  // The last lookup that finished, and the one running, so submit can wait for it instead of saving over the ticket.
  const known = useRef<{ code: string; found: TicketPrefill | null } | null>(null);
  const flight = useRef<{ code: string; promise: Promise<TicketPrefill | null> } | null>(null);
  const live = useRef(true);
  const dirty = JSON.stringify(v) !== JSON.stringify(init);
  const markClean = useUnsavedChanges(dirty);

  useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);
  // The dialog focuses its first field; the type control is not where work starts.
  useEffect(() => {
    document.getElementById(task ? IDS.status : IDS.ticket)?.focus();
  }, [task]);
  useEffect(() => {
    if (focus) document.getElementById(focus.id)?.focus();
  }, [focus]);
  useEffect(() => {
    if (!pending && document.activeElement === document.body && focusBack.current instanceof HTMLElement) focusBack.current.focus();
  }, [pending]);

  const listed = projectsFor(v.track);
  const open = sprintsFor(v.track);
  const off = isOff(projects.find((p) => p.id === v.projectId));
  const needsTicket = Boolean(task) && !task?.ticketCode;
  const readOnlyTicket = Boolean(task?.ticketCode);

  function clear() {
    setError("");
    setInvalid({});
  }
  function edit(patch: Partial<Values>) {
    set(patch);
    clear();
  }

  function switchTrack(next: Track, projectId?: string) {
    const keep = projectId ?? (projectsFor(next).some((p) => p.id === cur.current.projectId) ? cur.current.projectId : "");
    set({ track: next, projectId: keep, sprintId: next === cur.current.track ? cur.current.sprintId : defaultSprint(next) });
    clear();
  }

  /** One request per code at a time; a failed one is forgotten so the next call asks again. */
  function fetchPrefill(code: string): Promise<TicketPrefill | null> {
    if (flight.current?.code === code) return flight.current.promise;
    const promise = ticketPrefill(supabase, teamId, code).then(
      (found) => {
        known.current = { code, found };
        return found;
      },
      (e: unknown) => {
        if (flight.current?.promise === promise) flight.current = null;
        throw e;
      },
    );
    flight.current = { code, promise };
    return promise;
  }

  async function runLookup(raw: string) {
    const code = raw.trim();
    if (readOnlyTicket || code === looked.current) return;
    looked.current = code;
    const mine = ++seq.current;
    if (!code) { setLookup(null); return; }
    let found;
    try {
      found = await fetchPrefill(code);
    } catch {
      // Let the next blur try again.
      if (mine === seq.current) looked.current = "";
      return;
    }
    if (!live.current || mine !== seq.current) return;
    if (cur.current.ticket.trim() !== code) {
      // The field changed while waiting; let the new text be looked up.
      looked.current = "";
      return;
    }
    const now = cur.current;
    const keepPreset = presetTicket !== "" && code === presetTicket;
    if (found) {
      const track = keepPreset ? now.track : found.track ?? now.track;
      const listedHere = projectsFor(track);
      const project = found.projectId && listedHere.some((p) => p.id === found.projectId) ? found.projectId : undefined;
      setV((p) => ({
        ...p,
        title: p.title === "" ? found.title ?? "" : p.title,
        url: p.url === "" ? found.url ?? "" : p.url,
        ...(track !== p.track ? { track, sprintId: defaultSprint(track), projectId: project ?? "" }
          : project && !(keepPreset && p.projectId) ? { projectId: project } : {}),
      }));
      setLookup({ known: found.taskCount, preset: keepPreset });
      return;
    }
    setLookup("new");
    if (now.projectId) return;
    const prefix = code.split("-")[0].toUpperCase();
    const guess = projects.find((p) => p.active && p.prefixes.some((x) => x.toUpperCase() === prefix));
    if (!guess) return;
    if (!keepPreset && guess.name === "Automation Test" && guess.tracks.includes("automation")) switchTrack("automation", guess.id);
    else if (projectsFor(now.track).some((p) => p.id === guess.id)) set({ projectId: guess.id });
  }

  useEffect(() => {
    if (readOnlyTicket) return;
    const timer = setTimeout(() => void runLookup(v.ticket), 300);
    return () => clearTimeout(timer);
    // runLookup reads the latest values through refs; only the typed ticket restarts the timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v.ticket]);

  const hint = readOnlyTicket
    ? "A saved task keeps its ticket. To use another ticket, delete this task and add a new one."
    : lookup === "new" ? "New ticket. It is created when you add the task."
    : lookup ? `Known ticket with ${plural(lookup.known, "task", "tasks")}.${lookup.preset ? "" : " Type, title, link and project were filled in."}`
    : needsTicket ? "This task was imported without a ticket. Enter its ticket to save it."
    : HINT_DEFAULT;

  const hoursOf = (id: string, text: string): { value: number | null; bad: boolean } => {
    // A number input reports "1,5" as bad input with an empty value.
    if ((document.getElementById(id) as HTMLInputElement | null)?.validity.badInput) return { value: null, bad: true };
    if (text.trim() === "") return { value: null, bad: false };
    const n = Number(text);
    return { value: n, bad: !(n >= 0) };
  };
  const linkLines = v.links.split(/\s*\n\s*/).map((s) => s.trim()).filter(Boolean);
  const linkCount = off ? 0 : uniqueLinks([v.url.trim(), ...linkLines]).length;
  const sprintName = v.sprintId && v.sprintId !== chosen(v.track)?.id ? sprints.find((s) => s.id === v.sprintId)?.name : undefined;
  const bits = [linkCount ? plural(linkCount, "link", "links") : "", v.notes.trim() ? "notes" : "", sprintName ?? ""].filter(Boolean);

  function build(): { input: TaskInput | null; problems: Array<[Field, string]> } {
    const problems: Array<[Field, string]> = [];
    const ticket = v.ticket.trim();
    if (!off && (/^[-\s]*$/.test(ticket) || ticket.toLowerCase() === "no ticket")) problems.push(["ticket", "Enter a ticket."]);
    if (!v.projectId) problems.push(["project", "Choose a project."]);
    if (!off && !v.env) problems.push(["env", "Choose an environment."]);
    if (!v.status) problems.push(["status", "Choose a status."]);
    if (!v.priority) problems.push(["priority", "Choose a priority."]);
    if (!v.sprintId) problems.push(["sprint", `Every ${v.track === "automation" ? "automation " : ""}sprint is closed. Ask an admin to reopen or create one.`]);
    const url = v.url.trim();
    if (!off && url && !isUrl(url)) problems.push(["url", "Ticket link must start with http:// or https://."]);
    if (!off && linkLines.some((l) => !isUrl(l))) problems.push(["links", "Each other link must start with http:// or https://."]);
    if (v.start && v.end && v.end < v.start) problems.push(["end", "End date cannot be before the start date."]);
    const est = off ? { value: 0, bad: false } : hoursOf(IDS.est, v.est);
    const actual = off ? { value: 0, bad: false } : hoursOf(IDS.actual, v.actual);
    if (est.bad) problems.push(["est", "Estimate cannot be negative."]);
    if (actual.bad) problems.push(["actual", "Actual hours cannot be negative."]);
    if (problems.length || v.status === "" || v.priority === "") return { input: null, problems };
    return {
      problems,
      input: {
        ticketCode: off ? null : ticket, title: off ? null : v.title.trim() || null, url: off ? null : url || null, sprintId: v.sprintId, track: v.track,
        projectId: v.projectId, environment: off ? null : (v.env || null), priority: v.priority, status: v.status,
        startDate: v.start || null, endDate: v.end || null, estHours: est.value, actualHours: actual.value,
        links: off ? [] : linkLines, notes: v.notes.trim() || null,
      },
    };
  }

  async function submit() {
    if (lock.current) return;
    const { input, problems } = build();
    if (!input) {
      const bad: Partial<Record<Field, true>> = {};
      for (const [field] of problems) bad[field] = true;
      setInvalid(bad);
      setError(problems.map(([, m]) => m).join(" "));
      const first = problems[0]?.[0];
      if (first) {
        if (FOLD_FIELDS.includes(first)) setFoldOpen(true);
        setFocus({ id: IDS[first] });
      }
      return;
    }
    clear();
    lock.current = true;
    setPending(true);
    // save_task writes the ticket's title and link as sent: never send empty ones over a ticket that was not read yet.
    const code = input.ticketCode;
    if (!readOnlyTicket && code && known.current?.code !== code) {
      let found;
      try {
        found = await fetchPrefill(code);
      } catch {
        if (!live.current) return;
        setError(`Could not check ticket ${code}, so the task was not saved. Check your connection and try again.`);
        lock.current = false;
        setPending(false);
        return;
      }
      if (!live.current) return;
      if (found) {
        // Same rule as the prefill: only empty fields take the ticket's values. The form shows them too, in case the save fails.
        input.title ??= found.title;
        input.url ??= found.url;
        setV((p) => ({ ...p, title: p.title === "" ? found.title ?? "" : p.title, url: p.url === "" ? found.url ?? "" : p.url }));
      }
    }
    const label = taskLabel({ isOffDay: off, ticketCode: input.ticketCode, environment: input.environment, startDate: input.startDate });
    try {
      await saveTask(supabase, teamId, task?.id ?? null, input);
    } catch (e) {
      setError(friendlyError(e));
      lock.current = false;
      setPending(false);
      if (e instanceof UserError) await onStale();
      return;
    }
    markClean();
    toast(task ? `Changes saved: ${label}.` : `Task added: ${label}.`);
    onDone({ kind: task ? "saved" : "added", sprintId: input.sprintId, track: input.track });
  }

  async function remove() {
    if (!task || lock.current) return;
    const label = taskLabel(task);
    const ok = await confirm({ title: `Delete your ${label} task?`, body: "This cannot be undone.", confirmLabel: "Delete task", destructive: true });
    if (!ok || lock.current) return;
    lock.current = true;
    setPending(true);
    try {
      await deleteTask(supabase, task.id);
    } catch (e) {
      setError(friendlyError(e));
      lock.current = false;
      setPending(false);
      if (e instanceof UserError) await onStale();
      return;
    }
    markClean();
    toast(`Task deleted: ${label}.`);
    onDone({ kind: "deleted", sprintId: task.sprintId, track: task.track });
  }

  // Copies the saved task; edits typed into this form are not saved, so they are dropped only after asking.
  async function copyAsProd() {
    if (!task || lock.current) return;
    if (dirty) {
      const ok = await confirm({
        title: "Discard unsaved changes?",
        body: "Your changes to this task are not saved. The Prod task is copied from the saved task.",
        confirmLabel: "Discard and copy",
        destructive: true,
      });
      if (!ok || lock.current || !live.current) return;
    }
    markClean();
    onClose();
    onCopyAsProd({
      track: task.track, ticketCode: task.ticketCode, title: task.ticketTitle, url: task.ticketUrl, links: task.links,
      projectId: task.projectId ?? undefined, sprintId: task.sprintId, priority: task.priority ?? undefined, estHours: task.estHours,
      environment: "Prod", status: "To Do",
    });
  }

  const title = task ? `Edit ${taskLabel(task)}` : preset?.ticketCode ? `New task from ${preset.ticketCode}` : "New task";
  const canCopy = Boolean(task) && task?.environment === "Dev" && !task.isOffDay;
  const secondary = task ? (
    <>
      <Button variant="danger-outline" disabled={pending} onClick={() => void remove()}>Delete task</Button>
      {canCopy && <Button disabled={pending} onClick={() => void copyAsProd()}>Copy as Prod task</Button>}
    </>
  ) : undefined;

  return (
    <FormDialog
      open wide headClose title={title} submitLabel={task ? "Save changes" : "Add task"} pending={pending} error={error}
      secondary={secondary} onSubmit={() => void submit()} onClose={() => { markClean(); onClose(); }}
    >
      <fieldset className="form-lock" disabled={pending}>
        <div className="type-row">
          <fieldset>
            <legend className="vh">Type of work</legend>
            <div className="seg">
              {(["qa", "automation"] as const).map((t) => (
                <label key={t}>
                  <input type="radio" name="track" value={t} checked={v.track === t} onChange={() => switchTrack(t)} />
                  <span>{TRACK_LABEL[t]}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <p className="hint">Owner: {me} (you)</p>
        </div>
        <div className="form-grid">
          {!off && (
            <>
              <TextField
                id={IDS.ticket} label="Ticket" name="ticket" autoComplete="off" placeholder="BILL-2145" readOnly={readOnlyTicket}
                value={v.ticket} invalid={invalid.ticket} onChange={(e) => { setLookup(null); edit({ ticket: e.target.value }); }} onBlur={(e) => void runLookup(e.target.value)}
              />
              <TextField className="span-3" label="Title" name="title" autoComplete="off" value={v.title} onChange={(e) => edit({ title: e.target.value })} />
              <p className="hint span-4">{hint}</p>
            </>
          )}
          <Select className="phone-row" id={IDS.project} label="Project" value={v.projectId} invalid={invalid.project} onChange={(projectId) => edit({ projectId })}>
            <option value="">Choose a project</option>
            {listed.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
          {!off && (
            <Select className="phone-row" id={IDS.env} label="Environment" value={v.env} invalid={invalid.env} onChange={(env) => edit({ env: env as Env | "" })}>
              {v.env === "" && <option value="">Choose an environment</option>}
              {ENVS.map((e) => <option key={e}>{e}</option>)}
            </Select>
          )}
          <Select id={IDS.status} label="Status" value={v.status} invalid={invalid.status} onChange={(status) => edit({ status: status as Status | "" })}>
            {v.status === "" && <option value="">Choose a status</option>}
            {STATUSES.map((s) => <option key={s}>{s}</option>)}
          </Select>
          <Select id={IDS.priority} label="Priority" value={v.priority} invalid={invalid.priority} onChange={(priority) => edit({ priority: priority as Priority | "" })}>
            {v.priority === "" && <option value="">Choose a priority</option>}
            {PRIORITIES.map((p) => <option key={p}>{p}</option>)}
          </Select>
          <TextField label="Start date" name="start" type="date" value={v.start} onChange={(e) => edit({ start: e.target.value })} />
          <TextField id={IDS.end} label="End date" name="end" type="date" value={v.end} invalid={invalid.end} onChange={(e) => edit({ end: e.target.value })} />
          <TextField
            id={IDS.est} label="Estimate (h)" name="est" type="number" min={0} step="any" inputMode="decimal" disabled={off}
            value={off ? "0" : v.est} invalid={invalid.est} onChange={(e) => edit({ est: e.target.value })}
          />
          <TextField
            id={IDS.actual} label="Actual (h)" name="actual" type="number" min={0} step="any" inputMode="decimal" disabled={off}
            value={off ? "0" : v.actual} invalid={invalid.actual} onChange={(e) => edit({ actual: e.target.value })}
          />
          {off && <p className="hint span-4">Off day: no ticket and 0 hours. Set the dates of the days off.</p>}
        </div>
        <details className="form-more" open={foldOpen} onToggle={(e) => setFoldOpen(e.currentTarget.open)}>
          <summary>Links, notes and sprint {bits.length > 0 && <span className="hint">({bits.join(", ")})</span>}</summary>
          <div className="form-grid">
            {!off && (
              <TextField
                id={IDS.url} className="span-3" label="Ticket link" name="url" type="url" inputMode="url" autoComplete="off" placeholder="https://app.notion.com/p/..."
                value={v.url} invalid={invalid.url} onChange={(e) => edit({ url: e.target.value })}
              />
            )}
            <Select id={IDS.sprint} label="Sprint" value={v.sprintId} invalid={invalid.sprint} onChange={(sprintId) => edit({ sprintId })}>
              {open.map((s) => <option key={s.id} value={s.id}>{sprintLabel(s)}</option>)}
            </Select>
            {!off && (
              <Area
                id={IDS.links} label="Other links" rows={2} placeholder="One link per line: test sheet, doc, PR"
                hint="Shown by service name, for example Google Sheets or GitHub." value={v.links} invalid={invalid.links} onChange={(links) => edit({ links })}
              />
            )}
            <Area id="task-notes" label="Notes" rows={3} value={v.notes} onChange={(notes) => edit({ notes })} />
          </div>
        </details>
      </fieldset>
    </FormDialog>
  );
}
