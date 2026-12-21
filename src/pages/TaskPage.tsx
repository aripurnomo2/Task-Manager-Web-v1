import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { useNavigate } from "react-router";
import { criteriaFromList } from "../lib/export";
import type { Sprint, Track } from "../lib/planning";
import { loadPrefs } from "../lib/prefs";
import { weekdaysBetween } from "../lib/sprint-math";
import {
  EMPTY_FILTERS, filterTasks, groupByTicket, hasFilters, moreFilterCount, resultText, sortTasks, weekGroups, type Filters, type ListCtx,
} from "../lib/task-list";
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
import type { ExportState } from "./Export";
import { BarActions, NoSprintState, useListEdits, useReturnScroll, useScrollWhenReady, useTaskData } from "./tasks/taskPageParts";
import { FilterBar, readFilters, saveFilters } from "./tasks/FilterBar";
import { TaskForm, type TaskPreset } from "./tasks/TaskForm";
import { TaskList } from "./tasks/TaskList";

const COPY: Record<Track, { title: string; description: string; sprintLabel: string; noun: string }> = {
  qa: {
    title: "QA tasks", description: "Testing, bug finding and support work. You can update your own rows here.",
    sprintLabel: "Sprint", noun: "QA tasks",
  },
  automation: {
    title: "Automation", description: "Automation scenarios and scripts, in their own sprints. You can update your own rows here.",
    sprintLabel: "Automation sprint", noun: "automation tasks",
  },
};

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
  // Back from a ticket page: the list returns to where it was, once its tasks are on screen.
  const returnScroll = useReturnScroll();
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
    body = <NoSprintState track={track} />;
  } else {
    // Keyed by sprint: unsaved edits and the loaded list belong to one sprint and go when it changes.
    body = (
      <SprintTasks
        key={sprint.id} track={track} sprint={sprint} sprints={sprints} filters={filters} setFilters={setFilters}
        moreOpen={moreOpen} setMoreOpen={setMoreOpen} refocusRef={refocusRef} returnScroll={returnScroll}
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
  returnScroll: RefObject<number | null>;
};

type FormState = { key: number; task: Task | null; preset?: TaskPreset };

function SprintTasks({ track, sprint, sprints, filters, setFilters, moreOpen, setMoreOpen, refocusRef, returnScroll }: SprintTasksProps) {
  const { team, profile } = useTeam();
  const { chosen, choose } = useSprintChoice();
  const navigate = useNavigate();
  const copy = COPY[track];
  const [form, setForm] = useState<FormState | null>(null);
  const formSeq = useRef(0);
  const scope = useRef<HTMLDivElement>(null);
  const { data, loadError, refresh, retry } = useTaskData(team.id, { sprintIds: [sprint.id], track });
  useScrollWhenReady(returnScroll, data !== null || loadError !== null);

  useEffect(() => {
    if (refocusRef.current) {
      refocusRef.current = false;
      scope.current?.querySelector("select")?.focus();
    }
  }, [refocusRef]);

  const canEdit = useCallback((t: Task) => t.ownerId === team.memberId && team.isMember && !sprint.closed, [team.memberId, team.isMember, sprint.closed]);
  const tasks = useMemo(() => data?.tasks ?? [], [data]);
  const { edits, guard } = useListEdits(tasks, canEdit, refresh);

  const ctx = useMemo<ListCtx>(() => ({
    myId: team.memberId,
    owners: new Map((data?.owners ?? []).map((o) => [o.memberId, o])),
    sprintNames: new Map(sprints.map((s) => [s.id, s.name])),
  }), [team.memberId, data, sprints]);

  const filtered = hasFilters(filters);
  const list = useMemo(() => sortTasks(filterTasks(tasks, filters, ctx), filters.sort, ctx), [tasks, filters, ctx]);

  // A member or project kept from another sprint stays listed, so the select names the filter that is still applied.
  const members = useMemo(() => {
    const owning = new Set(tasks.map((t) => t.ownerId));
    const all = data?.owners ?? [];
    const list = all
      .filter((o) => (o.isMember && o.active) || owning.has(o.memberId) || o.memberId === filters.memberId)
      .map((o) => ({ value: o.memberId, label: o.name }));
    if (filters.memberId && !all.some((o) => o.memberId === filters.memberId)) list.push({ value: filters.memberId, label: "Unknown person" });
    return list;
  }, [data, tasks, filters.memberId]);
  const projectOptions = useMemo(() => {
    const used = new Set(tasks.map((t) => t.projectId));
    const all = data?.projects ?? [];
    const list = all
      .filter((p) => (p.active && p.tracks.includes(track)) || used.has(p.id) || p.id === filters.projectId)
      .map((p) => ({ value: p.id, label: p.name }));
    if (filters.projectId && !all.some((p) => p.id === filters.projectId)) list.push({ value: filters.projectId, label: "Unknown project" });
    return list;
  }, [data, tasks, track, filters.projectId]);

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

  // With unsaved row edits the unsaved-changes guard asks before the page changes.
  function exportThese() {
    const state: ExportState = { criteria: criteriaFromList(sprint, filters, team.memberId) };
    void navigate(`/t/${team.id}/export`, { state });
  }

  async function done(result: { kind: "added" | "saved" | "deleted"; sprintId: string; track: Track }) {
    setForm(null);
    const elsewhere = result.kind !== "deleted" && chosen(result.track)?.id !== result.sprintId;
    // A task saved into another sprint of this list opens that sprint, which drops unsaved row edits: ask first.
    if (elsewhere && (result.track !== track || await guard())) choose(result.track, result.sprintId);
    await refresh();
  }

  const addButton = canAdd ? <Button variant="primary" disabled={!data} onClick={() => openNew()}>Add new task</Button> : null;
  const empty = data !== null && tasks.length === 0;
  const workBar = (
    <>
      <div className="work-bar">
        <div className="work-scope" ref={scope}><SprintSelect track={track} label={copy.sprintLabel} onBeforeChange={beforeSprintChange} /></div>
        <BarActions edits={edits} add={addButton} hide={empty} />
      </div>
      <p className="form-error pending-error" role="alert">{edits.error}</p>
      <ClosedBanner sprint={sprint} isAdmin={team.isAdmin} teamId={team.id} />
    </>
  );

  let content;
  if (loadError) {
    content = <StateView state="error" message={loadError} onRetry={retry} />;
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
          {list.length > 0 && <Button small className="btn-quiet" onClick={exportThese}>Export these</Button>}
        </div>
        {list.length === 0 ? (
          <StateBlock
            title="No tasks match these filters" body="Try another member or status, or clear the filters."
            action={<Button onClick={clear}>Clear filters</Button>}
          />
        ) : (
          <TaskList
            sections={sections} showOwner={showOwner} owners={ctx.owners} canEdit={canEdit} edits={edits}
            listPref={loadPrefs(profile.id).lists} teamId={team.id} from={track} onEdit={openEdit}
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
