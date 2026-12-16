import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Link } from "react-router";
import { friendlyError } from "../lib/errors";
import type { Sprint, Track } from "../lib/planning";
import { loadPrefs } from "../lib/prefs";
import { weekdaysBetween } from "../lib/sprint-math";
import { supabase } from "../lib/supabase";
import { plural } from "../lib/task-format";
import {
  EMPTY_FILTERS, filterTasks, groupByTicket, hasFilters, moreFilterCount, resultText, sortTasks, weekGroups, type Filters, type ListCtx,
} from "../lib/task-list";
import { listOwners, listProjectDetails, listTasks, type Owner, type ProjectDetail, type Task } from "../lib/work";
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
import { FilterBar, readFilters, saveFilters } from "./tasks/FilterBar";
import { TaskForm, type TaskPreset } from "./tasks/TaskForm";
import { TaskList } from "./tasks/TaskList";
import { useInlineEdits } from "./tasks/useInlineEdits";

const COPY: Record<Track, { title: string; description: string; sprintLabel: string; noun: string; sprintWord: string }> = {
  qa: {
    title: "QA tasks", description: "Testing, bug finding and support work. You can update your own rows here.",
    sprintLabel: "Sprint", noun: "QA tasks", sprintWord: "sprint",
  },
  automation: {
    title: "Automation", description: "Automation scenarios and scripts, in their own sprints. You can update your own rows here.",
    sprintLabel: "Automation sprint", noun: "automation tasks", sprintWord: "automation sprint",
  },
};

type Data = { tasks: Task[]; owners: Owner[]; projects: ProjectDetail[] };

/** QA tasks or Automation: every task of the team in the sprint chosen for that track. */
export function TaskPage({ track }: { track: Track }) {
  const { team } = useTeam();
  const { sprints, chosen, reload, error, loaded } = useSprintChoice();
  const toast = useToast();
  const copy = COPY[track];
  useDocumentTitle(`${copy.title} - ${team.name} - QA Task Manager`);

  const filterKey = `qa-filters:${team.id}:${track}`;
  const [filters, setFilters] = useState<Filters>(() => readFilters(filterKey));
  // Coming back with More filters in use shows them open.
  const [moreOpen, setMoreOpen] = useState(() => moreFilterCount(filters) > 0);
  // Set when the sprint changes, so the new sprint's select gets the focus back.
  const refocusRef = useRef(false);
  useEffect(() => saveFilters(filterKey, filters), [filterKey, filters]);

  // A failed sprint reload with sprints already on screen keeps the page and says so in a toast.
  const hasSprints = sprints.length > 0;
  useEffect(() => {
    if (error && hasSprints) toast(error);
  }, [error, hasSprints, toast]);

  const sprint = chosen(track);
  const header = (
    <PageHeader crumbs={[{ label: team.name, to: `/t/${team.id}` }, { label: copy.title }]} title={copy.title} description={copy.description} />
  );

  let body: ReactNode;
  if (error && !hasSprints) {
    body = <StateView state="error" message={error} onRetry={() => void reload()} />;
  } else if (!loaded) {
    body = <StateView state="loading" />;
  } else if (!sprint) {
    body = (
      <StateBlock
        title={`This team has no ${copy.sprintWord} yet`}
        body={team.isAdmin ? `Create the first ${copy.sprintWord}, then everyone can add tasks to it.` : `Ask a team admin to create the first ${copy.sprintWord}.`}
        action={team.isAdmin ? <Link className="btn btn-primary" to={`/t/${team.id}/sprints`}>Create {copy.sprintWord}</Link> : undefined}
      />
    );
  } else {
    // Keyed by sprint: unsaved edits and the loaded list belong to one sprint and go when it changes.
    body = (
      <SprintTasks
        key={sprint.id} track={track} sprint={sprint} sprints={sprints} filters={filters} setFilters={setFilters}
        moreOpen={moreOpen} setMoreOpen={setMoreOpen} refocusRef={refocusRef}
      />
    );
  }

  return <>{header}{body}</>;
}

type SprintTasksProps = {
  track: Track; sprint: Sprint; sprints: Sprint[];
  filters: Filters; setFilters: (update: (f: Filters) => Filters) => void;
  moreOpen: boolean; setMoreOpen: (update: (open: boolean) => boolean) => void;
  refocusRef: RefObject<boolean>;
};

type FormState = { key: number; task: Task | null; preset?: TaskPreset };

function SprintTasks({ track, sprint, sprints, filters, setFilters, moreOpen, setMoreOpen, refocusRef }: SprintTasksProps) {
  const { team, profile } = useTeam();
  const { chosen, choose, reload } = useSprintChoice();
  const toast = useToast();
  const copy = COPY[track];
  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const seq = useRef(0);
  const formSeq = useRef(0);
  const live = useRef(true);
  const shown = useRef(false);
  const scope = useRef<HTMLDivElement>(null);

  useEffect(() => {
    live.current = true;
    if (refocusRef.current) {
      refocusRef.current = false;
      scope.current?.querySelector("select")?.focus();
    }
    return () => { live.current = false; };
  }, [refocusRef]);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const [tasks, owners, projects] = await Promise.all([
        listTasks(supabase, team.id, { sprintIds: [sprint.id], track }),
        listOwners(supabase, team.id),
        listProjectDetails(supabase, team.id),
      ]);
      if (!live.current || mine !== seq.current) return;
      setData({ tasks, owners, projects });
      setLoadError(null);
      shown.current = true;
    } catch (e) {
      if (!live.current || mine !== seq.current) return;
      // A list already on screen stays; only a first load turns into the error state.
      if (shown.current) toast(friendlyError(e));
      else setLoadError(friendlyError(e));
    }
  }, [team.id, sprint.id, track, toast]);

  useEffect(() => {
    // Deferred a tick so the effect itself does not set state.
    void Promise.resolve().then(load);
  }, [load]);

  // After any save, delete or refusal: the list, the sprints (one may have closed) and, through reload, the sidebar counts.
  const refresh = useCallback(async () => {
    await Promise.all([load(), reload()]);
  }, [load, reload]);

  const canEdit = useCallback((t: Task) => t.ownerId === team.memberId && team.isMember && !sprint.closed, [team.memberId, team.isMember, sprint.closed]);
  const tasks = useMemo(() => data?.tasks ?? [], [data]);
  // Only rows the person may change take part in inline edits, so a sprint that closes drops them.
  const editable = useMemo(() => tasks.filter(canEdit), [tasks, canEdit]);
  const edits = useInlineEdits(editable, { onSaved: refresh });
  const guard = useDiscardGuard({
    title: "Discard unsaved changes?",
    body: `You have ${plural(edits.count, "unsaved change", "unsaved changes")}. They will be lost.`,
    confirmLabel: "Discard changes",
    destructive: true,
  });

  const ctx = useMemo<ListCtx>(() => ({
    myId: team.memberId,
    owners: new Map((data?.owners ?? []).map((o) => [o.memberId, o])),
    sprintNames: new Map(sprints.map((s) => [s.id, s.name])),
  }), [team.memberId, data, sprints]);

  const filtered = hasFilters(filters);
  const list = useMemo(() => sortTasks(filterTasks(tasks, filters, ctx), filters.sort, ctx), [tasks, filters, ctx]);

  const members = useMemo(() => {
    const owning = new Set(tasks.map((t) => t.ownerId));
    return (data?.owners ?? [])
      .filter((o) => (o.isMember && o.active) || owning.has(o.memberId))
      .map((o) => ({ value: o.memberId, label: o.name }));
  }, [data, tasks]);
  const projectOptions = useMemo(() => {
    const used = new Set(tasks.map((t) => t.projectId));
    return (data?.projects ?? [])
      .filter((p) => (p.active && p.tracks.includes(track)) || used.has(p.id))
      .map((p) => ({ value: p.id, label: p.name }));
  }, [data, tasks, track]);

  const canAdd = team.isMember && !sprint.closed;
  const openNew = (preset?: TaskPreset) => setForm({ key: ++formSeq.current, task: null, preset: preset ?? { track, sprintId: sprint.id } });
  const openEdit = (t: Task) => setForm({ key: ++formSeq.current, task: t });
  const beforeSprintChange = async () => {
    const ok = await guard();
    if (ok) refocusRef.current = true;
    return ok;
  };
  const change = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }));
  const clear = () => setFilters((f) => ({ ...EMPTY_FILTERS, sort: f.sort }));

  async function done(result: { kind: "added" | "saved" | "deleted"; sprintId: string; track: Track }) {
    setForm(null);
    const elsewhere = result.kind !== "deleted" && chosen(result.track)?.id !== result.sprintId;
    // A task saved into another sprint of this list opens that sprint, which drops unsaved row edits: ask first.
    if (elsewhere && (result.track !== track || await guard())) choose(result.track, result.sprintId);
    await refresh();
  }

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
        <div className="work-scope" ref={scope}><SprintSelect track={track} label={copy.sprintLabel} onBeforeChange={beforeSprintChange} /></div>
        {!empty && barActions && <div className="work-actions">{barActions}</div>}
      </div>
      <p className="form-error pending-error" role="alert">{edits.error}</p>
      <ClosedBanner sprint={sprint} isAdmin={team.isAdmin} teamId={team.id} />
    </>
  );

  let content;
  if (loadError) {
    content = <StateView state="error" message={loadError} onRetry={() => { setLoadError(null); void load(); }} />;
  } else if (!data) {
    content = <StateView state="loading" />;
  } else if (empty) {
    content = <StateBlock title={`No ${copy.noun} in ${sprint.name} yet`} body="Tasks from the whole team will be listed here." action={addButton} />;
  } else {
    const showOwner = new Set(list.map((t) => t.ownerId)).size > 1;
    // A sprint longer than a week is split into weeks so a long automation list stays readable.
    const byWeek = track === "automation" && weekdaysBetween(sprint.startDate, sprint.endDate) > 5;
    const sections = byWeek
      ? weekGroups(list, filters.sort).map((w) => ({
          heading: <h2 className="week-head">{w.label} <span className="count">{w.tasks.length}</span></h2>,
          blocks: groupByTicket(w.tasks),
        }))
      : [{ blocks: groupByTicket(list) }];
    content = (
      <>
        <FilterBar
          filters={filters} onChange={change} members={members} projects={projectOptions}
          open={moreOpen} onToggle={() => setMoreOpen((o) => !o)}
        />
        <div className="result-line">
          <span role="status">{resultText(list, tasks.length, filtered, ctx)}</span>
          {filtered && <Button small className="btn-quiet" onClick={clear}>Clear filters</Button>}
        </div>
        {list.length === 0 ? (
          <StateBlock
            title="No tasks match these filters" body="Try another member or status, or clear the filters."
            action={<Button onClick={clear}>Clear filters</Button>}
          />
        ) : (
          <TaskList
            sections={sections} showOwner={showOwner} owners={ctx.owners} canEdit={canEdit} edits={edits}
            listPref={loadPrefs(profile.id).lists} teamId={team.id} onEdit={openEdit}
          />
        )}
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
