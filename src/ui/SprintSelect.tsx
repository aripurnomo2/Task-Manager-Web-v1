import { useId } from "react";
import { sprintLabel } from "../lib/task-format";
import type { Track } from "../lib/planning";
import { useSprintChoice } from "../team/SprintChoice";

/** The sprint chosen for one track. onBeforeChange can veto the switch (for example unsaved edits). */
export function SprintSelect({ track, label, onBeforeChange }: {
  track: Track;
  label: string;
  onBeforeChange?: () => Promise<boolean>;
}) {
  const { sprints, chosen, choose } = useSprintChoice();
  const id = useId();
  const list = sprints.filter((s) => s.track === track);
  if (list.length === 0) return <></>;
  const current = chosen(track);

  async function onChange(sprintId: string) {
    if (onBeforeChange && !(await onBeforeChange())) return;
    choose(track, sprintId);
  }

  return (
    <label className="sprint-field" htmlFor={id}>
      <span className="vh">{label}</span>
      <select id={id} className="sprint-select" value={current?.id ?? ""} onChange={(e) => void onChange(e.target.value)}>
        {list.map((s) => <option key={s.id} value={s.id}>{sprintLabel(s)}</option>)}
      </select>
    </label>
  );
}
