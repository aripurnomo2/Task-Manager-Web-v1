import { useId, useRef, useState, type FormEvent } from "react";
import { UserError, friendlyError } from "../../lib/errors";
import { addProject, removeProjectFromTrack, type Project, type Track } from "../../lib/planning";
import { supabase } from "../../lib/supabase";
import { useTeam } from "../../team/TeamContext";
import { Button } from "../../ui/Button";
import { useConfirm } from "../../ui/ConfirmDialog";
import { TextField } from "../../ui/Field";
import { useToast } from "../../ui/Toast";
import { useUnsavedChanges } from "../../ui/unsaved";

const TRACKS: { track: Track; label: string }[] = [
  { track: "qa", label: "QA tasks" },
  { track: "automation", label: "Automation" },
];
const labelOf = (track: Track) => TRACKS.find((t) => t.track === track)!.label;
const isOffDay = (p: Project) => p.name.toLowerCase() === "offday";

type Props = {
  projects: Project[];
  /** Task count per project and type of work, keyed `${projectId}|${track}`. */
  counts: Map<string, number>;
  /** Reloads the lists after a change. */
  onChanged: () => Promise<void>;
};

export function Projects({ projects, counts, onChanged }: Props) {
  const { team } = useTeam();
  const toast = useToast();
  const confirm = useConfirm();
  const busy = useRef(false);

  async function remove(project: Project, track: Track) {
    if (busy.current) return;
    const ok = await confirm({
      title: `Remove the project ${project.name}?`,
      body: "No task uses it yet.",
      confirmLabel: "Remove project",
      destructive: true,
    });
    if (!ok || busy.current) return;
    busy.current = true;
    try {
      await removeProjectFromTrack(supabase, project, track);
      toast(`Project removed: ${project.name}.`);
    } catch (e) {
      toast(friendlyError(e));
    } finally {
      busy.current = false;
    }
    // Also after a refusal: a task may have appeared meanwhile, so the list needs the new counts.
    await onChanged();
  }

  return (
    <section className="section" aria-labelledby="projects-heading">
      <h2 id="projects-heading">Projects</h2>
      <p className="section-note">Projects that are in use cannot be removed, so old tasks keep their label.</p>
      {TRACKS.map(({ track, label }) => (
        <div className="subsection" key={track}>
          <h3>{label}</h3>
          <div className="table-wrap">
            <table className="stack-table">
              <thead>
                <tr>
                  <th scope="col">Project</th>
                  <th scope="col" className="num">Tasks</th>
                  <th scope="col"><span className="vh">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {projects.filter((p) => p.tracks.includes(track)).map((p) => {
                  const used = counts.get(`${p.id}|${track}`) ?? 0;
                  return (
                    <tr key={p.id}>
                      <td data-label="Project">{p.name}{isOffDay(p) && <span className="muted"> (no ticket, 0 hours)</span>}</td>
                      <td data-label="Tasks" className="num">{used}</td>
                      <td data-label="">
                        {team.isAdmin && !isOffDay(p) && (used > 0
                          ? <span className="muted">In use</span>
                          : <Button small variant="danger-outline" onClick={() => void remove(p, track)} aria-label={`Remove ${p.name} from ${label}`}>Remove</Button>)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ))}
      {team.isAdmin && <AddProject projects={projects} onChanged={onChanged} />}
    </section>
  );
}

function AddProject({ projects, onChanged }: { projects: Project[]; onChanged: () => Promise<void> }) {
  const { team } = useTeam();
  const toast = useToast();
  const selectId = useId();
  const [name, setName] = useState("");
  const [track, setTrack] = useState<Track>("qa");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const lock = useRef(false);
  const markClean = useUnsavedChanges(name !== "");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const clean = name.trim();
    let problem = "";
    if (!clean) problem = "Enter a project name.";
    else if (projects.some((p) => p.tracks.includes(track) && p.name.toLowerCase() === clean.toLowerCase())) {
      problem = `This project already exists for ${labelOf(track)}.`;
    }
    if (problem) {
      setError(problem);
      document.getElementById("project-name")?.focus();
      return;
    }
    setError("");
    lock.current = true;
    setPending(true);
    try {
      await addProject(supabase, team.id, clean, track);
    } catch (e) {
      setError(friendlyError(e));
      lock.current = false;
      setPending(false);
      // The list on screen was out of date (stale write, or the project already exists), so show the current one.
      if (e instanceof UserError) await onChanged();
      return;
    }
    setName("");
    markClean();
    toast(`Project added: ${clean}.`);
    lock.current = false;
    setPending(false);
    await onChanged();
  }

  return (
    <div className="subsection">
      <h3>Add a project</h3>
      <form className="inline-form" noValidate onSubmit={submit}>
        <TextField id="project-name" label="Name" name="name" autoComplete="off" value={name} error={error}
          onChange={(e) => { setName(e.target.value); setError(""); }} />
        <div className="field">
          <label htmlFor={selectId}>Used for</label>
          <select id={selectId} name="track" value={track} onChange={(e) => { setTrack(e.target.value as Track); setError(""); }}>
            {TRACKS.map((t) => <option key={t.track} value={t.track}>{t.label}</option>)}
          </select>
        </div>
        <Button type="submit" variant="blue" pending={pending}>Add project</Button>
      </form>
    </div>
  );
}
