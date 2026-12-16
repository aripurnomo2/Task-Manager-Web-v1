import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  capacityMonths, capacityTable, draftNumbers, latestHoursPerDay, listCapacity, monthOpen, readCapacityDraft, readNumber,
  saveMyCapacity, sprintsNote, type CapacityDraft, type CapacityRow,
} from "../lib/capacity";
import { friendlyError } from "../lib/errors";
import { pct, sprintsInMonth, utilTone, weekdaysInMonth } from "../lib/metrics";
import { STALE } from "../lib/people";
import { localToday, monthLabel } from "../lib/sprint-math";
import { supabase } from "../lib/supabase";
import { hours } from "../lib/task-format";
import { listOwners, listTasks, type Owner, type Task } from "../lib/work";
import { useSprintChoice } from "../team/SprintChoice";
import { useTeam } from "../team/TeamContext";
import { Button } from "../ui/Button";
import { PageHeader } from "../ui/PageHeader";
import { StateBlock, StateView } from "../ui/StateView";
import { useToast } from "../ui/Toast";
import { useDiscardGuard, useUnsavedChanges } from "../ui/unsaved";
import { useDocumentTitle } from "../ui/useDocumentTitle";

const DESCRIPTION =
  "Hours each person has per month, shared by QA tasks and automation. Available hours = (working days − leave days) × hours per day. Everyone fills in their own row.";

type Field = keyof CapacityDraft;
const FIELDS: Array<{ key: Field; label: string }> = [
  { key: "workingDays", label: "Working days" },
  { key: "hoursPerDay", label: "Hours per day" },
  { key: "leaveDays", label: "Leave days" },
];
const NO_BAD: Record<Field, boolean> = { workingDays: false, hoursPerDay: false, leaveDays: false };

const storeKey = (teamId: string) => `qa-capacity-month:${teamId}`;
function readStoredMonth(teamId: string): string | null {
  try {
    return sessionStorage.getItem(storeKey(teamId));
  } catch {
    return null;
  }
}
function storeMonth(teamId: string, month: string) {
  try {
    sessionStorage.setItem(storeKey(teamId), month);
  } catch {
    // Storage can be off; the month is then only kept while the page is open.
  }
}

/** Capacity: each person's hours for one month against the work they logged in that month's sprints. */
export function Capacity() {
  const { team } = useTeam();
  const { sprints, reload, error, loaded } = useSprintChoice();
  const toast = useToast();
  useDocumentTitle(`Capacity - ${team.name} - QA Task Manager`);

  // A failed sprint reload with sprints already on screen keeps the page and says so in a toast.
  const hasSprints = sprints.length > 0;
  useEffect(() => {
    if (error && hasSprints) toast(error);
  }, [error, hasSprints, toast]);

  let body: ReactNode;
  if (error && !hasSprints) body = <StateView state="error" message={error} onRetry={() => void reload()} />;
  else if (!loaded) body = <StateView state="loading" />;
  else body = <CapacityMonth />;

  return (
    <>
      <PageHeader crumbs={[{ label: team.name, to: `/t/${team.id}` }, { label: "Capacity" }]} title="Capacity" description={DESCRIPTION} />
      {body}
    </>
  );
}

type CapacityData = { rows: CapacityRow[]; tasks: Task[]; owners: Owner[]; lastHours: number | null };

/**
 * The capacity rows, tasks and people of one month. A newer request wins; a table already on screen stays when a reload
 * fails (toast) and only a first load turns into the error state. memberId also loads the person's latest hours per day.
 */
function useCapacityData(teamId: string, month: string, sprintIds: string[], memberId: string | null) {
  const { reload } = useSprintChoice();
  const toast = useToast();
  const ids = sprintIds.join(",");
  const key = `${month}|${ids}`;
  const [loaded, setLoaded] = useState<{ key: string; data: CapacityData } | null>(null);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);
  const seq = useRef(0);
  const live = useRef(true);
  const shown = useRef<string | null>(null);

  useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    const loading = `${month}|${ids}`;
    try {
      const [rows, tasks, owners, lastHours] = await Promise.all([
        listCapacity(supabase, teamId, month),
        listTasks(supabase, teamId, { sprintIds: ids ? ids.split(",") : [] }),
        listOwners(supabase, teamId),
        // Only a default for a new row: without it, hours per day starts empty.
        memberId ? latestHoursPerDay(supabase, teamId, memberId).catch(() => null) : Promise.resolve(null),
      ]);
      if (!live.current || mine !== seq.current) return;
      setLoaded({ key: loading, data: { rows, tasks, owners, lastHours } });
      setFailed(null);
      shown.current = loading;
    } catch (e) {
      if (!live.current || mine !== seq.current) return;
      if (shown.current === loading) toast(friendlyError(e));
      else setFailed({ key: loading, message: friendlyError(e) });
    }
  }, [teamId, month, ids, memberId, toast]);

  useEffect(() => {
    // Deferred a tick so the effect itself does not set state.
    void Promise.resolve().then(load);
  }, [load]);

  // After a save or a refusal: the month and the sprints (the month may have closed).
  const refresh = useCallback(async () => {
    await Promise.all([load(), reload()]);
  }, [load, reload]);
  const retry = useCallback(() => {
    setFailed(null);
    void load();
  }, [load]);

  return {
    data: loaded?.key === key ? loaded.data : null,
    loadError: failed?.key === key ? failed.message : null,
    refresh, retry,
  };
}

type Draft = { start: CapacityDraft; values: CapacityDraft };

function CapacityMonth() {
  const { team } = useTeam();
  const { sprints } = useSprintChoice();
  const toast = useToast();
  const today = localToday();
  const months = capacityMonths(sprints, today);
  const [picked, setPicked] = useState(() => readStoredMonth(team.id));
  // A remembered month that no longer has a sprint falls back to this month.
  const month = picked && months.includes(picked) ? picked : `${today.slice(0, 7)}-01`;
  const label = monthLabel(month);
  const counted = sprintsInMonth(sprints, month);
  const open = monthOpen(sprints, month);
  const canWrite = team.isMember && open;
  const { data, loadError, refresh, retry } = useCapacityData(
    team.id, month, counted.map((s) => s.id), team.isMember ? team.memberId : null,
  );

  const [draft, setDraft] = useState<Draft | null>(null);
  const [bad, setBad] = useState(NO_BAD);
  const [invalid, setInvalid] = useState<ReadonlySet<Field>>(new Set());
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const inputs = useRef<Partial<Record<Field, HTMLInputElement | null>>>({});
  const editButton = useRef<HTMLButtonElement>(null);
  const monthSelect = useRef<HTMLSelectElement>(null);
  // Where focus goes after the row turns into inputs or back: the first input, or the bar's button.
  const focusNext = useRef<"input" | "bar" | null>(null);
  const selectId = useId();
  const errorId = useId();

  const dirty = draft !== null && (FIELDS.some((f) => draft.values[f.key] !== draft.start[f.key]) || Object.values(bad).some(Boolean));
  const markClean = useUnsavedChanges(dirty);
  const guard = useDiscardGuard({
    title: "Discard unsaved changes?",
    body: "The values you typed in your row will be lost.",
    confirmLabel: "Discard changes",
    destructive: true,
  });

  useEffect(() => {
    if (focusNext.current === "input" && draft) {
      focusNext.current = null;
      inputs.current.workingDays?.focus();
    } else if (focusNext.current === "bar" && !draft && data) {
      focusNext.current = null;
      (editButton.current ?? monthSelect.current)?.focus();
    }
  }, [draft, data]);

  const mine = data?.rows.find((r) => r.memberId === team.memberId) ?? null;

  function startEdit() {
    if (!data) return;
    const values: CapacityDraft = mine
      ? { workingDays: String(mine.workingDays), hoursPerDay: String(mine.hoursPerDay), leaveDays: String(mine.leaveDays) }
      : { workingDays: String(weekdaysInMonth(month)), hoursPerDay: data.lastHours === null ? "" : String(data.lastHours), leaveDays: "0" };
    setDraft({ start: values, values });
    setBad(NO_BAD);
    setInvalid(new Set());
    setMessage(null);
    focusNext.current = "input";
  }

  function stopEdit() {
    setDraft(null);
    setBad(NO_BAD);
    setInvalid(new Set());
    focusNext.current = "bar";
  }

  async function discard() {
    if (!(await guard())) return;
    stopEdit();
    setMessage(null);
  }

  async function changeMonth(next: string) {
    if (!(await guard())) return;
    if (draft) stopEdit();
    setMessage(null);
    setPicked(next);
    storeMonth(team.id, next);
  }

  // React skips onChange when a number input's value stays "" (unreadable text such as "1,5"), so onInput calls this too.
  function typed(field: Field, input: HTMLInputElement) {
    const value = input.value;
    const isBad = input.validity.badInput;
    setDraft((d) => d && { ...d, values: { ...d.values, [field]: value } });
    setBad((b) => (b[field] === isBad ? b : { ...b, [field]: isBad }));
    setInvalid((s) => (s.has(field) ? new Set([...s].filter((f) => f !== field)) : s));
    setMessage(null);
  }

  async function save() {
    if (!draft || lock.current) return;
    const read = readCapacityDraft(draft.values, bad);
    if ("error" in read) {
      const unreadable = FIELDS.map((f) => f.key).filter((k) => bad[k] || readNumber(draft.values[k]) === null);
      const marked = unreadable.length ? unreadable : (["leaveDays"] as Field[]);
      setInvalid(new Set(marked));
      setMessage(read.error);
      inputs.current[marked[0]]?.focus();
      return;
    }
    lock.current = true;
    setSaving(true);
    setMessage(null);
    try {
      await saveMyCapacity(supabase, team.id, team.memberId, month, read);
      toast(`Capacity saved for ${label}.`);
      await refresh();
      markClean();
      stopEdit();
    } catch (e) {
      const text = friendlyError(e);
      setMessage(text);
      // Refused because the month closed or the row changed: show the latest state, read only when the month closed.
      if (text === STALE) {
        await refresh();
        markClean();
        stopEdit();
      }
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }

  let actions: ReactNode = null;
  if (draft) {
    actions = (
      <>
        <span className="pending-note">Editing your row</span>
        <Button disabled={saving} onClick={() => void discard()}>Discard</Button>
        <Button variant="primary" pending={saving} onClick={() => void save()}>Save capacity</Button>
      </>
    );
  } else if (data && canWrite && (mine || data.rows.length > 0)) {
    actions = <Button ref={editButton} variant="primary" onClick={startEdit}>{mine ? "Edit my capacity" : "Add my capacity"}</Button>;
  }

  let content: ReactNode;
  if (loadError) {
    content = <StateView state="error" message={loadError} onRetry={retry} />;
  } else if (!data) {
    content = <StateView state="loading" />;
  } else if (data.rows.length === 0 && !draft) {
    content = (
      <StateBlock
        title={`Capacity for ${label} was not recorded`}
        body={open ? "Add your working days, hours per day and leave for this month." : "Every sprint in this month is closed."}
        action={canWrite ? <Button ref={editButton} variant="primary" onClick={startEdit}>Add my capacity</Button> : undefined}
      />
    );
  } else {
    // While editing, the person's row computes from what is typed (an unreadable field counts as 0).
    const own: CapacityRow | null = draft ? { memberId: team.memberId, month, ...draftNumbers(draft.values) } : null;
    const rows = !own ? data.rows : mine ? data.rows.map((r) => (r.memberId === team.memberId ? own : r)) : [...data.rows, own];
    const table = capacityTable(month, sprints, data.tasks, rows, data.owners);
    // A new row sits at the top while it is being filled in.
    const lines = own && !mine
      ? [...table.lines.filter((l) => l.memberId === team.memberId), ...table.lines.filter((l) => l.memberId !== team.memberId)]
      : table.lines;
    content = (
      <>
        <div className="table-wrap">
          <table className="stack-table cap-table">
            <thead>
              <tr>
                <th scope="col">Member</th>
                {FIELDS.map((f) => <th key={f.key} scope="col" className="num">{f.label}</th>)}
                <th scope="col" className="num">QA tasks done</th>
                <th scope="col" className="num">Automation done</th>
                <th scope="col" className="num">Available (h)</th>
                <th scope="col" className="num">Estimate (h)</th>
                <th scope="col" className="num">Actual (h)</th>
                <th scope="col" className="num">Remaining (h)</th>
                <th scope="col">Utilization</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => {
                const isOwn = l.memberId === team.memberId;
                const editing = isOwn && draft !== null;
                return (
                  <tr key={l.memberId} className={editing ? "is-changed" : isOwn ? "is-own" : undefined}>
                    <td data-label="Member">{l.name}{isOwn && <> <span className="tag tag-own">You</span></>}</td>
                    {FIELDS.map((f) => (
                      <td key={f.key} data-label={f.label} className="num">
                        {editing ? (
                          <input
                            ref={(el) => { inputs.current[f.key] = el; }}
                            className="cap-input" type="number" disabled={saving} min="0" step="0.5" inputMode="decimal" aria-label={f.label}
                            value={draft.values[f.key]} aria-invalid={invalid.has(f.key) || undefined}
                            aria-describedby={invalid.has(f.key) ? errorId : undefined}
                            onChange={(e) => typed(f.key, e.currentTarget)}
                            onInput={(e) => typed(f.key, e.currentTarget)}
                          />
                        ) : hours(l[f.key])}
                      </td>
                    ))}
                    <Figures line={l} />
                  </tr>
                );
              })}
              <tr className="total">
                <td data-label="Member">
                  Team
                  {table.recorded < table.people && <span className="team-count">{table.recorded} of {table.people} people</span>}
                </td>
                <td data-label="" /><td data-label="" /><td data-label="" />
                <Figures line={table.team} />
              </tr>
            </tbody>
          </table>
        </div>
        {table.missing.length > 0 && (
          <p className="section-note cap-note"><b>No capacity yet:</b> {table.missing.join(", ")}. Their tasks are not in the Team row.</p>
        )}
        <p className="section-note cap-note">
          Done is done tasks out of all tasks in the month. Utilization is actual hours divided by available hours for the whole month:{" "}
          <b className="util util-done">green</b> from 70% to 100%, <b className="util util-progress">yellow</b> below 70%,{" "}
          <b className="util util-blocked">red</b> above 100%.
        </p>
      </>
    );
  }

  return (
    <>
      <div className="work-bar">
        <div className="work-scope">
          <div className="sprint-field">
            <label className="vh" htmlFor={selectId}>Month</label>
            <select
              ref={monthSelect} id={selectId} className="sprint-select" value={month} disabled={saving}
              onChange={(e) => void changeMonth(e.target.value)}
            >
              {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
            </select>
          </div>
        </div>
        {actions && <div className="work-actions">{actions}</div>}
      </div>
      <p className="form-error pending-error" id={errorId} role="alert">{message}</p>
      <p className="section-note">{sprintsNote(counted, month)}</p>
      {!open && <div className="banner" role="note"><span>Every sprint in {label} is closed, so capacity is read only.</span></div>}
      {content}
    </>
  );
}

type Numbers = { qaDone: string; autoDone: string; available: number; estimate: number; actual: number; remaining: number; utilization: number };

/** The computed cells of a person's row or the Team row. */
function Figures({ line }: { line: Numbers }) {
  const tone = utilTone(line.utilization);
  return (
    <>
      <td data-label="QA tasks done" className="num">{line.qaDone}</td>
      <td data-label="Automation done" className="num">{line.autoDone}</td>
      <td data-label="Available (h)" className="num">{hours(line.available)}</td>
      <td data-label="Estimate (h)" className="num">{hours(line.estimate)}</td>
      <td data-label="Actual (h)" className="num">{hours(line.actual)}</td>
      <td data-label="Remaining (h)" className="num">{hours(line.remaining)}</td>
      <td data-label="Utilization">
        <b className={`util util-${tone.cls}`}>{pct(line.utilization)}<span className="vh"> ({tone.word.toLowerCase()})</span></b>
      </td>
    </>
  );
}
