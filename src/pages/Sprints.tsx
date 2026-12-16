import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { friendlyError } from "../lib/errors";
import { STALE } from "../lib/people";
import {
  closeSprint, deleteSprint, getSprintLengths, listSprints, makeActive, reopenSprint, saveSprintLength, workCounts,
  type Sprint, type Track,
} from "../lib/planning";
import {
  LENGTH_LIMITS, fmtRange, lengthHint, lengthText, localToday, monthLabel, nextSprint, readLength, sprintStatus,
  type LengthUnit, type SprintLength,
} from "../lib/sprint-math";
import { supabase } from "../lib/supabase";
import { plural } from "../lib/task-format";
import { useSprintChoice } from "../team/SprintChoice";
import { useTeam } from "../team/TeamContext";
import { Button } from "../ui/Button";
import { useConfirm } from "../ui/ConfirmDialog";
import { PageHeader } from "../ui/PageHeader";
import { StateView } from "../ui/StateView";
import { useToast } from "../ui/Toast";
import { useDocumentTitle } from "../ui/useDocumentTitle";
import { useUnsavedChanges } from "../ui/unsaved";
import { SprintDialog } from "./SprintDialog";

type Counts = Map<string, { total: number; notDone: number }>;
type Data = { sprints: Sprint[]; lengths: Record<Track, SprintLength>; counts: Counts };

const TRACKS: { track: Track; heading: string; newLabel: string; noun: string; empty: string }[] = [
  { track: "qa", heading: "QA task sprints", newLabel: "New QA task sprint", noun: "QA task", empty: "No QA task sprints yet." },
  { track: "automation", heading: "Automation sprints", newLabel: "New automation sprint", noun: "Automation", empty: "No automation sprints yet." },
];
const UNITS: LengthUnit[] = ["days", "weeks", "months"];

type Handlers = {
  onNew: (track: Track) => void;
  onEdit: (sprint: Sprint) => void;
};

type DialogState = { track: Track; sprint: Sprint | null };

export function Sprints() {
  const { team } = useTeam();
  const { reload: reloadChoice } = useSprintChoice();
  const toast = useToast();
  useDocumentTitle(`Sprints - ${team.name} - QA Task Manager`);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [dialog, setDialog] = useState<DialogState | null>(null);

  const fetchAll = useCallback(async (): Promise<Data> => {
    const [sprints, lengths, work] = await Promise.all([
      listSprints(supabase, team.id),
      getSprintLengths(supabase, team.id),
      workCounts(supabase, team.id),
    ]);
    const counts: Counts = new Map();
    for (const w of work) {
      const c = counts.get(w.sprintId) ?? { total: 0, notDone: 0 };
      counts.set(w.sprintId, { total: c.total + w.total, notDone: c.notDone + w.notDone });
    }
    return { sprints, lengths, counts };
  }, [team.id]);

  useEffect(() => {
    if (!team.isAdmin) return;
    let live = true;
    fetchAll().then(
      (d) => { if (live) { setData(d); setError(null); } },
      (e) => { if (live) setError(friendlyError(e)); },
    );
    return () => { live = false; };
  }, [fetchAll, attempt, team.isAdmin]);

  // After any change, the sprint choice behind QA tasks, Automation, My work and the ticket page reloads too.
  const refresh = useCallback(async () => {
    void reloadChoice();
    try {
      setData(await fetchAll());
    } catch (e) {
      toast(friendlyError(e));
    }
  }, [fetchAll, toast, reloadChoice]);

  // After a stale refusal: reload, and if the sprint being edited is gone, close the dialog (it could never save).
  const onDialogStale = async () => {
    void reloadChoice();
    try {
      const fresh = await fetchAll();
      setData(fresh);
      if (dialog?.sprint && !fresh.sprints.some((s) => s.id === dialog.sprint?.id)) {
        setDialog(null);
        toast(STALE);
      }
    } catch (e) {
      toast(friendlyError(e));
    }
  };

  const header = (
    <PageHeader
      crumbs={[{ label: team.name, to: `/t/${team.id}` }, { label: "Sprints" }]}
      title="Sprints"
      description="QA tasks and automation each have their own sprints and sprint length. Capacity is set per month: a sprint counts toward the month that holds most of its working days."
    />
  );

  if (!team.isAdmin) {
    return (
      <>
        {header}
        <div className="state">
          <h2>Only team admins manage sprints</h2>
          <p>Ask an admin of {team.name} if a sprint needs to change.</p>
        </div>
      </>
    );
  }

  return (
    <>
      {header}
      {data ? (
        <>
          {TRACKS.map((t) => (
            <TrackSection key={t.track} {...t} data={data} onChanged={refresh}
              onNew={(track) => setDialog({ track, sprint: null })} onEdit={(sprint) => setDialog({ track: sprint.track, sprint })} />
          ))}
          <p className="section-note">Active is the sprint everyone sees first. Closed sprints are read only until reopened.</p>
          {dialog && (
            <SprintDialog
              key={dialog.sprint?.id ?? `new-${dialog.track}`}
              track={dialog.track}
              sprint={dialog.sprint}
              sprints={data.sprints.filter((s) => s.track === dialog.track)}
              length={data.lengths[dialog.track]}
              onDone={async () => { setDialog(null); await refresh(); }}
              onClose={() => setDialog(null)}
              onStale={onDialogStale}
            />
          )}
        </>
      ) : error ? (
        <StateView state="error" message={error} onRetry={() => { setError(null); setAttempt((n) => n + 1); }} />
      ) : (
        <StateView state="loading" />
      )}
    </>
  );
}

type SectionProps = Handlers & {
  track: Track;
  heading: string;
  newLabel: string;
  noun: string;
  empty: string;
  data: Data;
  onChanged: () => Promise<void>;
};

function TrackSection({ track, heading, newLabel, noun, empty, data, onChanged, onNew, onEdit }: SectionProps) {
  const toast = useToast();
  const confirm = useConfirm();
  const busy = useRef(false);
  const list = data.sprints.filter((s) => s.track === track);
  const active = list.find((s) => s.isActive && !s.closed);
  const today = localToday();

  /** Runs one action; after it, and after a refusal, reloads so the table shows what is true now. */
  async function act(run: () => Promise<void>, done: string) {
    busy.current = true;
    try {
      await run();
      toast(done);
    } catch (e) {
      toast(friendlyError(e));
    } finally {
      busy.current = false;
    }
    await onChanged();
  }

  async function activate(s: Sprint) {
    if (busy.current) return;
    if (active && active.id !== s.id) {
      const ok = await confirm({
        title: `Make ${s.name} the active sprint?`,
        body: `Everyone opens ${s.name} first. ${active.name} stays open until you close it.`,
        confirmLabel: `Make ${s.name} active`,
      });
      if (!ok || busy.current) return;
    }
    await act(() => makeActive(supabase, s.id), `${s.name} is now the active ${track === "automation" ? "automation " : ""}sprint.`);
  }

  async function close(s: Sprint) {
    if (busy.current) return;
    const notDone = data.counts.get(s.id)?.notDone ?? 0;
    const ok = await confirm({
      title: `Close ${s.name}?`,
      body: `Tasks and capacity become read only.${notDone ? ` ${plural(notDone, "task is", "tasks are")} not done; owners can add them to the next sprint.` : ""}`,
      confirmLabel: `Close ${s.name}`,
    });
    if (!ok || busy.current) return;
    await act(() => closeSprint(supabase, s.id), `${s.name} is closed.`);
  }

  async function reopen(s: Sprint) {
    if (busy.current) return;
    await act(() => reopenSprint(supabase, s.id), `${s.name} is open again.`);
  }

  async function remove(s: Sprint) {
    if (busy.current) return;
    const ok = await confirm({
      title: `Delete ${s.name}?`,
      body: "It has no tasks.",
      confirmLabel: "Delete sprint",
      destructive: true,
    });
    if (!ok || busy.current) return;
    await act(() => deleteSprint(supabase, s.id), `Sprint deleted: ${s.name}.`);
  }

  return (
    <section className="section sprint-section" aria-labelledby={`${track}-sprints-heading`}>
      <div className="section-head">
        <h2 id={`${track}-sprints-heading`}>{heading}</h2>
        <Button variant="blue" onClick={() => onNew(track)}>{newLabel}</Button>
      </div>
      <LengthForm track={track} noun={noun} saved={data.lengths[track]} sprints={list} today={today} onSaved={onChanged} />
      {list.length === 0 ? (
        <p className="muted">{empty}</p>
      ) : (
        <div className="table-wrap">
          <table className="stack-table">
            <thead>
              <tr>
                <th scope="col">Sprint</th>
                <th scope="col">Dates</th>
                <th scope="col" className="num">Working days</th>
                <th scope="col">Status</th>
                <th scope="col" className="num">Tasks</th>
                <th scope="col">Capacity month</th>
                <th scope="col"><span className="vh">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {list.map((s) => {
                const tasks = data.counts.get(s.id)?.total ?? 0;
                return (
                  <tr key={s.id}>
                    <td data-label="Sprint"><b>{s.name}</b></td>
                    <td data-label="Dates" className="nowrap">{fmtRange(s.startDate, s.endDate)}</td>
                    <td data-label="Working days" className="num">{s.workingDays}</td>
                    <td data-label="Status"><b>{sprintStatus(s, today)}</b></td>
                    <td data-label="Tasks" className="num">{tasks}</td>
                    <td data-label="Capacity month">{monthLabel(s.capacityMonth)}</td>
                    <td data-label="">
                      <div className="row-actions">
                        {!s.closed && <Button small onClick={() => onEdit(s)} aria-label={`Edit ${s.name}`}>Edit</Button>}
                        {!s.closed && !s.isActive && <Button small onClick={() => void activate(s)} aria-label={`Make active ${s.name}`}>Make active</Button>}
                        {!s.closed && <Button small onClick={() => void close(s)} aria-label={`Close ${s.name}`}>Close</Button>}
                        {s.closed && <Button small onClick={() => void reopen(s)} aria-label={`Reopen ${s.name}`}>Reopen</Button>}
                        {!s.isActive && tasks === 0 && (
                          <Button small variant="danger-outline" onClick={() => void remove(s)} aria-label={`Delete ${s.name}`}>Delete</Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function LengthForm({ track, noun, saved, sprints, today, onSaved }: {
  track: Track;
  noun: string;
  saved: SprintLength;
  sprints: Sprint[];
  today: string;
  onSaved: () => Promise<void>;
}) {
  const { team } = useTeam();
  const toast = useToast();
  const [count, setCount] = useState(String(saved.count));
  const [unit, setUnit] = useState<LengthUnit>(saved.unit);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const lock = useRef(false);
  const hintId = `len-${track}-hint`;
  const errorId = `len-${track}-error`;
  const read = readLength(count, unit);
  const valid = !("error" in read);
  const dirty = count !== String(saved.count) || unit !== saved.unit;
  const markClean = useUnsavedChanges(dirty);
  const n = Number(count);
  const one = valid && n === 1;
  const hint = "error" in read
    ? "Existing sprints keep their dates."
    : lengthHint(nextSprint(sprints.map((s) => ({ name: s.name, endDate: s.endDate })), read, today), unit);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    if ("error" in read) {
      setError(read.error);
      document.getElementById(`len-${track}-number`)?.focus();
      return;
    }
    setError("");
    lock.current = true;
    setPending(true);
    try {
      await saveSprintLength(supabase, team.id, track, read);
    } catch (e) {
      setError(friendlyError(e));
      lock.current = false;
      setPending(false);
      return;
    }
    setCount(String(read.count));
    markClean();
    toast(`${noun} sprint length saved: ${lengthText(read)}.`);
    lock.current = false;
    setPending(false);
    await onSaved();
  }

  return (
    <form className="inline-form cadence-form" noValidate onSubmit={submit}>
      <fieldset className="field length-field">
        <legend>Sprint length</legend>
        <div className="length-inputs">
          <input
            id={`len-${track}-number`}
            type="number" min={1} max={LENGTH_LIMITS[unit].max} step={1} inputMode="numeric"
            aria-label="Number" aria-describedby={error ? `${errorId} ${hintId}` : hintId} aria-invalid={error ? true : undefined}
            value={count}
            onChange={(e) => { setCount(e.target.value); setError(""); }}
          />
          <select aria-label="Unit" value={unit} onChange={(e) => { setUnit(e.target.value as LengthUnit); setError(""); }}>
            {UNITS.map((u) => <option key={u} value={u}>{one ? LENGTH_LIMITS[u].one : LENGTH_LIMITS[u].many}</option>)}
          </select>
        </div>
      </fieldset>
      <Button type="submit" pending={pending}>Save length</Button>
      {error && <p className="form-error" id={errorId} role="alert">{error}</p>}
      <span className="hint" id={hintId}>{hint}</span>
    </form>
  );
}
