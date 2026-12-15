import { useRef, useState } from "react";
import { UserError, friendlyError } from "../lib/errors";
import { createSprint, updateSprint, type Sprint, type SprintInput, type Track } from "../lib/planning";
import { capacityMonth, monthLabel, nextSprint, localToday, weekdaysBetween, type SprintLength } from "../lib/sprint-math";
import { supabase } from "../lib/supabase";
import { useTeam } from "../team/TeamContext";
import { TextField } from "../ui/Field";
import { FormDialog } from "../ui/FormDialog";
import { useToast } from "../ui/Toast";
import { useUnsavedChanges } from "../ui/unsaved";

type Props = {
  track: Track;
  /** The sprint being edited; null opens a new one. */
  sprint: Sprint | null;
  /** This type's sprints, for the default name and the duplicate check. */
  sprints: Sprint[];
  length: SprintLength;
  /** Called after a save, to close the dialog and reload the list. */
  onDone: () => Promise<void> | void;
  onClose: () => void;
  /** Called after a refusal because the list changed underneath, to reload it while the dialog stays open. */
  onStale: () => Promise<void> | void;
};

const FIELD_IDS = { name: "sprint-name", start: "sprint-start", end: "sprint-end", days: "sprint-days" } as const;
type Invalid = Partial<Record<keyof typeof FIELD_IDS, true>>;

export function SprintDialog({ track, sprint, sprints, length, onDone, onClose, onStale }: Props) {
  const { team } = useTeam();
  const toast = useToast();
  const [initial] = useState(() => sprint ?? nextSprint(sprints.map((s) => ({ name: s.name, endDate: s.endDate })), length, localToday()));
  const [name, setName] = useState(initial.name);
  const [startDate, setStartDate] = useState(initial.startDate);
  const [endDate, setEndDate] = useState(initial.endDate);
  const [days, setDays] = useState(String(initial.workingDays));
  const [touched, setTouched] = useState(sprint !== null);
  const [error, setError] = useState("");
  const [invalid, setInvalid] = useState<Invalid>({});
  const [pending, setPending] = useState(false);
  const lock = useRef(false);
  const dirty = name !== initial.name || startDate !== initial.startDate || endDate !== initial.endDate || days !== String(initial.workingDays);
  const markClean = useUnsavedChanges(dirty);

  const label = track === "automation" ? "automation" : "QA task";
  const ordered = Boolean(startDate && endDate && endDate >= startDate);
  const weekdays = ordered ? weekdaysBetween(startDate, endDate) : 0;
  const shownDays = touched ? days : ordered ? String(weekdays) : "";

  function clear() {
    setError("");
    setInvalid({});
  }

  async function submit() {
    if (lock.current) return;
    const clean = name.trim();
    const bad: Invalid = {};
    const problems: string[] = [];
    const refuse = (key: keyof Invalid, message: string) => { bad[key] = true; problems.push(message); };
    if (!clean) refuse("name", "Enter a name.");
    else if (sprints.some((s) => s.id !== sprint?.id && s.name.trim().toLowerCase() === clean.toLowerCase())) {
      refuse("name", `Another ${label} sprint already has this name.`);
    }
    if (!startDate) refuse("start", "Choose a start date.");
    if (!endDate) refuse("end", "Choose an end date.");
    if (startDate && endDate && endDate < startDate) refuse("end", "End date cannot be before the start date.");
    const count = shownDays.trim() === "" ? NaN : Number(shownDays);
    if (ordered && !(count >= 0 && count <= weekdays)) refuse("days", `Working days must be between 0 and ${weekdays}.`);
    if (problems.length) {
      setInvalid(bad);
      setError(problems.join(" "));
      const first = (["name", "start", "end", "days"] as const).find((k) => bad[k]);
      if (first) document.getElementById(FIELD_IDS[first])?.focus();
      return;
    }
    clear();
    lock.current = true;
    setPending(true);
    const input: SprintInput = { name: clean, startDate, endDate, workingDays: count };
    try {
      if (sprint) await updateSprint(supabase, sprint.id, input);
      else await createSprint(supabase, team.id, track, input);
    } catch (e) {
      const code = (e as { code?: string } | null)?.code;
      if (code === "23505") setError(`Another ${label} sprint already has this name.`);
      else setError(friendlyError(e));
      lock.current = false;
      setPending(false);
      if (e instanceof UserError || code === "23505" || code === "23503") await onStale();
      return;
    }
    markClean();
    toast(sprint ? `Changes saved: ${clean}.` : `Sprint created: ${clean}.`);
    await onDone();
  }

  const title = sprint ? `Edit ${sprint.name}` : track === "automation" ? "New automation sprint" : "New QA task sprint";
  return (
    <FormDialog open title={title} submitLabel={sprint ? "Save changes" : "Create sprint"} pending={pending} error={error} onSubmit={() => void submit()} onClose={() => { markClean(); onClose(); }}>
      <div className="form-grid">
        <TextField
          id={FIELD_IDS.name} className="span-4" label="Name" name="name" autoComplete="off" value={name} invalid={invalid.name}
          onChange={(e) => { setName(e.target.value); clear(); }}
        />
        <TextField
          id={FIELD_IDS.start} className="span-2" label="Start date" name="start" type="date" value={startDate} invalid={invalid.start}
          onChange={(e) => { setStartDate(e.target.value); clear(); }}
        />
        <TextField
          id={FIELD_IDS.end} className="span-2" label="End date" name="end" type="date" value={endDate} invalid={invalid.end}
          onChange={(e) => { setEndDate(e.target.value); clear(); }}
        />
        <TextField
          id={FIELD_IDS.days} className="span-4" label="Working days" name="workingDays" type="number" min={0} max={weekdays} step="any" inputMode="decimal"
          value={shownDays} invalid={invalid.days}
          hint={`${weekdays} weekdays between the dates. Lower it for public holidays.`}
          onChange={(e) => { setDays(e.target.value); setTouched(true); clear(); }}
        />
      </div>
      {ordered && <p className="hint">Capacity month: {monthLabel(capacityMonth(startDate, endDate))}.</p>}
    </FormDialog>
  );
}
