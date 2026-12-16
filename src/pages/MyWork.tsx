import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import type { Sprint, Track } from "../lib/planning";
import { loadPrefs } from "../lib/prefs";
import { groupByTicket, statusGroups } from "../lib/task-list";
import type { Task } from "../lib/work";
import { useSprintChoice } from "../team/SprintChoice";
import { useTeam } from "../team/TeamContext";
import { Button } from "../ui/Button";
import { ClosedBanner } from "../ui/ClosedBanner";
import { PageHeader } from "../ui/PageHeader";
import { SprintSelect } from "../ui/SprintSelect";
import { StateBlock, StateView } from "../ui/StateView";
import { useToast } from "../ui/Toast";
import { useDocumentTitle } from "../ui/useDocumentTitle";
import { StatusBadge, TaskList } from "./tasks/TaskList";
import { TaskForm, type TaskPreset } from "./tasks/TaskForm";
import { BarActions, useListEdits, useReturnScroll, useScrollWhenReady, useTaskData } from "./tasks/taskPageParts";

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
    body = <MineTasks track={track} setTrack={setTrack} qa={qa} auto={auto} />;
  }
  return <>{header}{body}</>;
}

type FormState = { key: number; task: Task | null; preset?: TaskPreset };

function MineTasks({ track, setTrack, qa, auto }: {
  track: Track; setTrack: (t: Track) => void; qa: Sprint | null; auto: Sprint | null;
}) {
  const { team, profile } = useTeam();
  const { chosen, choose } = useSprintChoice();
  const sprint = track === "qa" ? qa : auto;
  const copy = COPY[track];
  const [form, setForm] = useState<FormState | null>(null);
  const formSeq = useRef(0);

  const qaId = qa?.id;
  const autoId = auto?.id;
  const sprintIds = useMemo(() => [qaId, autoId].filter((id): id is string => !!id), [qaId, autoId]);
  const { data, loadError, refresh, retry } = useTaskData(team.id, { sprintIds, ownerId: team.memberId });
  // Back from a ticket page: the list returns to where it was, once its tasks are on screen.
  const returnScroll = useReturnScroll();
  useScrollWhenReady(returnScroll, data !== null || loadError !== null);

  const all = useMemo(() => data?.tasks ?? [], [data]);
  const ofTrack = useCallback((t: Track) => all.filter((x) => x.track === t && x.sprintId === (t === "qa" ? qaId : autoId)), [all, qaId, autoId]);
  const tasks = useMemo(() => ofTrack(track), [ofTrack, track]);
  const canEdit = useCallback((t: Task) => t.ownerId === team.memberId && team.isMember && !sprint?.closed, [team.memberId, team.isMember, sprint?.closed]);
  const { edits, guard } = useListEdits(tasks, canEdit, refresh);

  const owners = useMemo(() => new Map((data?.owners ?? []).map((o) => [o.memberId, o])), [data]);
  const canAdd = team.isMember && !!sprint && !sprint.closed;
  const openNew = (preset?: TaskPreset) => {
    if (sprint) setForm({ key: ++formSeq.current, task: null, preset: preset ?? { track, sprintId: sprint.id } });
  };
  const openEdit = (t: Task) => setForm({ key: ++formSeq.current, task: t });

  async function done(result: { kind: "added" | "saved" | "deleted"; sprintId: string; track: Track }) {
    setForm(null);
    const elsewhere = result.kind !== "deleted" && chosen(result.track)?.id !== result.sprintId;
    // A task saved into another sprint or type opens it, which drops unsaved row edits: ask first.
    if (elsewhere && await leaveEdits()) {
      if (result.track !== track) setTrack(result.track);
      choose(result.track, result.sprintId);
    }
    await refresh();
  }

  // The view moves to another sprint or type: ask first, and drop the edits that were confirmed away.
  async function leaveEdits() {
    if (!(await guard())) return false;
    if (edits.count > 0) edits.discardAll();
    return true;
  }
  async function pickTrack(t: Track) {
    if (t !== track && (await leaveEdits())) setTrack(t);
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
  const empty = data !== null && tasks.length === 0;
  const workBar = (
    <>
      <div className="work-bar">
        <div className="work-scope">
          {segment}
          <SprintSelect track={track} label={copy.sprintLabel} onBeforeChange={leaveEdits} />
        </div>
        <BarActions edits={edits} add={addButton} hide={empty} />
      </div>
      <p className="form-error pending-error" role="alert">{edits.error}</p>
      {sprint && <ClosedBanner sprint={sprint} isAdmin={team.isAdmin} teamId={team.id} />}
    </>
  );

  let content: ReactNode;
  if (loadError) {
    content = <StateView state="error" message={loadError} onRetry={retry} />;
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
        <TaskList
          sections={sections} showOwner={false} owners={owners} canEdit={canEdit} edits={edits}
          listPref={loadPrefs(profile.id).lists} teamId={team.id} from="my-work" onEdit={openEdit}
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
