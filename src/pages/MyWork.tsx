import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { friendlyError } from "../lib/errors";
import type { Sprint, Track } from "../lib/planning";
import { loadPrefs } from "../lib/prefs";
import { plural } from "../lib/task-format";
import { groupByTicket, statusGroups } from "../lib/task-list";
import { listOwners, listProjectDetails, listTasks, type Owner, type ProjectDetail, type Task } from "../lib/work";
import { supabase } from "../lib/supabase";
import { useSprintChoice } from "../team/SprintChoice";
import { useTeam } from "../team/TeamContext";
import { Button } from "../ui/Button";
import { ClosedBanner } from "../ui/ClosedBanner";
import { PageHeader } from "../ui/PageHeader";
import { SprintSelect } from "../ui/SprintSelect";
import { StateBlock, StateView } from "../ui/StateView";
import { useToast } from "../ui/Toast";
import { useDocumentTitle } from "../ui/useDocumentTitle";
import { useDiscardGuard } from "../ui/unsaved";
import { StatusBadge, TaskList } from "./tasks/TaskList";
import { TaskForm, type TaskPreset } from "./tasks/TaskForm";
import { useInlineEdits } from "./tasks/useInlineEdits";

const TRACKS: Track[] = ["qa", "automation"];
const SEGMENT: Record<Track, string> = { qa: "QA tasks", automation: "Automation" };
const COPY: Record<Track, { noun: string; sprintLabel: string; sprintWord: string }> = {
  qa: { noun: "QA tasks", sprintLabel: "Sprint", sprintWord: "sprint" },
  automation: { noun: "automation tasks", sprintLabel: "Automation sprint", sprintWord: "automation sprint" },
};
const DESCRIPTION = "Your own tasks. Change status or actual hours, then save once.";

const trackKey = (teamId: string) => `qa-mine-track:${teamId}`;
function readTrack(teamId: string): Track {
  try {
    return sessionStorage.getItem(trackKey(teamId)) === "automation" ? "automation" : "qa";
  } catch {
    return "qa";
  }
}

/** My work: the person's own tasks in the sprint chosen for a type, grouped by status. */
export function MyWork() {
  const { team } = useTeam();
  const { sprints, chosen, reload, error, loaded } = useSprintChoice();
  const toast = useToast();
  useDocumentTitle(`My work - ${team.name} - QA Task Manager`);
  const [track, setTrackState] = useState<Track>(() => readTrack(team.id));
  const setTrack = (t: Track) => {
    setTrackState(t);
    try { sessionStorage.setItem(trackKey(team.id), t); } catch { /* storage blocked */ }
  };

  const hasSprints = sprints.length > 0;
  useEffect(() => {
    if (error && hasSprints) toast(error);
  }, [error, hasSprints, toast]);

  const crumbs = [{ label: team.name, to: `/t/${team.id}` }, { label: "My work" }];
  if (!team.isMember) {
    return (
      <>
        <PageHeader crumbs={crumbs} title="My work" />
        <StateBlock
          title="You have Admin access only"
          body="Logging tasks needs Member access. An admin can add it on the Team page."
          action={<Link className="btn" to={`/t/${team.id}/team`}>Open Team</Link>}
        />
      </>
    );
  }
  const header = <PageHeader crumbs={crumbs} title="My work" description={DESCRIPTION} />;
  const qa = chosen("qa");
  const auto = chosen("automation");

  let body: ReactNode;
  if (error && !hasSprints) {
    body = <StateView state="error" message={error} onRetry={() => void reload()} />;
  } else if (!loaded) {
    body = <StateView state="loading" />;
  } else {
    // Keyed by both chosen sprints and the type: unsaved edits and the loaded list belong to them and go when they change.
    body = <MineTasks key={`${qa?.id}:${auto?.id}:${track}`} track={track} setTrack={setTrack} qa={qa} auto={auto} />;
  }
  return <>{header}{body}</>;
}

type Data = { tasks: Task[]; owners: Owner[]; projects: ProjectDetail[] };
type FormState = { key: number; task: Task | null; preset?: TaskPreset };

function MineTasks({ track, setTrack, qa, auto }: {
  track: Track; setTrack: (t: Track) => void; qa: Sprint | null; auto: Sprint | null;
}) {
  const { team, profile } = useTeam();
  const { chosen, choose, reload } = useSprintChoice();
  const toast = useToast();
  const sprint = track === "qa" ? qa : auto;
  const copy = COPY[track];
  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const seq = useRef(0);
  const formSeq = useRef(0);
  const live = useRef(true);
  const shown = useRef(false);

  useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);

  const qaId = qa?.id;
  const autoId = auto?.id;
  const load = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const sprintIds = [qaId, autoId].filter((id): id is string => !!id);
      const [tasks, owners, projects] = await Promise.all([
        listTasks(supabase, team.id, { sprintIds, ownerId: team.memberId }),
        listOwners(supabase, team.id),
        listProjectDetails(supabase, team.id),
      ]);
      if (!live.current || mine !== seq.current) return;
      setData({ tasks, owners, projects });
      setLoadError(null);
      shown.current = true;
    } catch (e) {
      if (!live.current || mine !== seq.current) return;
      if (shown.current) toast(friendlyError(e));
      else setLoadError(friendlyError(e));
    }
  }, [team.id, team.memberId, qaId, autoId, toast]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const refresh = useCallback(async () => {
    await Promise.all([load(), reload()]);
  }, [load, reload]);

  const all = useMemo(() => data?.tasks ?? [], [data]);
  const ofTrack = useCallback((t: Track) => all.filter((x) => x.track === t && x.sprintId === (t === "qa" ? qaId : autoId)), [all, qaId, autoId]);
  const tasks = useMemo(() => ofTrack(track), [ofTrack, track]);
  const canEdit = useCallback((t: Task) => t.ownerId === team.memberId && team.isMember && !sprint?.closed, [team.memberId, team.isMember, sprint?.closed]);
  const editable = useMemo(() => tasks.filter(canEdit), [tasks, canEdit]);
  const edits = useInlineEdits(editable, { onSaved: refresh });
  const guard = useDiscardGuard({
    title: "Discard unsaved changes?",
    body: `You have ${plural(edits.count, "unsaved change", "unsaved changes")}. They will be lost.`,
    confirmLabel: "Discard changes",
    destructive: true,
  });

  const owners = useMemo(() => new Map((data?.owners ?? []).map((o) => [o.memberId, o])), [data]);
  const canAdd = team.isMember && !!sprint && !sprint.closed;
  const openNew = (preset?: TaskPreset) => {
    if (sprint) setForm({ key: ++formSeq.current, task: null, preset: preset ?? { track, sprintId: sprint.id } });
  };
  const openEdit = (t: Task) => setForm({ key: ++formSeq.current, task: t });

  async function done(result: { kind: "added" | "saved" | "deleted"; sprintId: string; track: Track }) {
    setForm(null);
    const elsewhere = result.kind !== "deleted" && chosen(result.track)?.id !== result.sprintId;
    // A task saved into another sprint opens that sprint, which drops unsaved row edits: ask first.
    if (elsewhere && (result.track !== track || await guard())) {
      if (result.track !== track) setTrack(result.track);
      choose(result.track, result.sprintId);
    }
    await refresh();
  }

  const beforeSprintChange = () => guard();
  async function pickTrack(t: Track) {
    if (t === track) return;
    if (!(await guard())) return;
    setTrack(t);
  }

  const segment = (
    <fieldset className="mine-seg">
      <legend className="vh">Type of work</legend>
      <div className="seg">
        {TRACKS.map((k) => (
          <label key={k}>
            <input type="radio" name="mine-track" value={k} checked={k === track} onChange={() => void pickTrack(k)} />
            <span>{SEGMENT[k]}{data ? ` (${ofTrack(k).length})` : ""}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );

  const addButton = canAdd ? <Button variant="primary" disabled={!data} onClick={() => openNew()}>Add new task</Button> : null;
  const barActions = edits.count >= 2 ? (
    <>
      <span className="pending-note" role="status">{plural(edits.count, "unsaved change", "unsaved changes")}</span>
      <Button disabled={edits.saving} onClick={edits.discardAll}>Discard all</Button>
      <Button variant="primary" pending={edits.saving} onClick={() => void edits.saveAll()}>Save all</Button>
    </>
  ) : addButton;

  const empty = data !== null && tasks.length === 0;
  const workBar = (
    <>
      <div className="work-bar">
        <div className="work-scope">
          {segment}
          <SprintSelect track={track} label={copy.sprintLabel} onBeforeChange={beforeSprintChange} />
        </div>
        {!empty && barActions && <div className="work-actions">{barActions}</div>}
      </div>
      <p className="form-error pending-error" role="alert">{edits.error}</p>
      {sprint && <ClosedBanner sprint={sprint} isAdmin={team.isAdmin} teamId={team.id} />}
    </>
  );

  let content: ReactNode;
  if (loadError) {
    content = <StateView state="error" message={loadError} onRetry={() => { setLoadError(null); void load(); }} />;
  } else if (!sprint) {
    content = (
      <StateBlock
        title={`This team has no ${copy.sprintWord} yet`}
        body={team.isAdmin ? `Create the first ${copy.sprintWord}, then everyone can add tasks to it.` : `Ask a team admin to create the first ${copy.sprintWord}.`}
        action={team.isAdmin ? <Link className="btn btn-primary" to={`/t/${team.id}/sprints`}>Create {copy.sprintWord}</Link> : undefined}
      />
    );
  } else if (!data) {
    content = <StateView state="loading" />;
  } else if (empty) {
    content = (
      <StateBlock
        title={`You have no ${copy.noun} in ${sprint.name}`}
        body={sprint.closed ? "This sprint is closed." : "Add what you work on this sprint and it shows up here."}
        action={addButton}
      />
    );
  } else {
    const sections = statusGroups(tasks).map((g) => ({
      heading: (
        <h2 className="status-head">
          <StatusBadge status={g.status} /> <span className="count">{g.tasks.length}</span>
        </h2>
      ),
      // Keys are per status so a ticket in two groups opens and closes on its own in each.
      blocks: groupByTicket(g.tasks).map((b) => ({ ...b, key: `${g.status ?? "none"}:${b.key}` })),
    }));
    content = (
      <>
        <div className="result-line" />
        <TaskList
          sections={sections} showOwner={false} owners={owners} canEdit={canEdit} edits={edits}
          listPref={loadPrefs(profile.id).lists} teamId={team.id} onEdit={openEdit}
        />
      </>
    );
  }

  return (
    <>
      {workBar}
      {content}
      {form && data && (
        <TaskForm
          key={form.key} teamId={team.id} me={profile.displayName} projects={data.projects} task={form.task} preset={form.preset}
          onDone={(r) => void done(r)} onCopyAsProd={openNew} onClose={() => setForm(null)} onStale={refresh}
        />
      )}
    </>
  );
}
