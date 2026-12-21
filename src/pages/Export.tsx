import { useEffect, useId, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";
import { capacityMonths } from "../lib/capacity";
import {
  CAPACITY_COLUMNS, TASK_COLUMNS, defaultCriteria, exportFileName, exportRows, exportSummary, type ExportCriteria,
} from "../lib/export";
import { buildCsv, buildXlsx } from "../lib/export-file";
import type { Track } from "../lib/planning";
import { saveFile } from "../lib/save-file";
import { localToday, monthLabel } from "../lib/sprint-math";
import { plural, sprintLabel } from "../lib/task-format";
import { ENVS, PRIORITIES, STATUSES } from "../lib/work";
import { useSprintChoice } from "../team/SprintChoice";
import { useTeam } from "../team/TeamContext";
import { Button } from "../ui/Button";
import { MultiSelect, type MultiOption } from "../ui/MultiSelect";
import { PageHeader } from "../ui/PageHeader";
import { StateView } from "../ui/StateView";
import { useToast } from "../ui/Toast";
import { useDocumentTitle } from "../ui/useDocumentTitle";
import { savedCriteria } from "./export/saved-criteria";
import { useExportData } from "./export/useExportData";
import { NoSprintState } from "./tasks/taskPageParts";

/** Router state sent by Export these on a task list. */
export type ExportState = { criteria: ExportCriteria };

/** Export: the team's tasks or capacity as a CSV or Excel file. */
export function Export() {
  const { team } = useTeam();
  const { sprints, reload, error, loaded } = useSprintChoice();
  const toast = useToast();
  useDocumentTitle(`Export - ${team.name} - QA Task Manager`);

  // A failed sprint reload with sprints already on screen keeps the page and says so in a toast.
  const hasSprints = sprints.length > 0;
  useEffect(() => {
    if (error && hasSprints) toast(error);
  }, [error, hasSprints, toast]);

  let body: ReactNode;
  if (error && !hasSprints) body = <StateView state="error" message={error} onRetry={() => void reload()} />;
  else if (!loaded) body = <StateView state="loading" />;
  else if (!hasSprints) body = <NoSprintState track="qa" />;
  else body = <ExportForm key={team.id} />;

  return (
    <>
      <PageHeader
        crumbs={[{ label: team.name, to: `/t/${team.id}` }, { label: "Export" }]} title="Export"
        description="Download tasks or capacity as a CSV or Excel file."
      />
      {body}
    </>
  );
}

const list = (values: readonly string[]): MultiOption[] => values.map((v) => ({ value: v, label: v }));
const STATUS_OPTIONS = [...list(STATUSES), { value: "", label: "No status" }];
const ENV_OPTIONS = [...list(ENVS), { value: "", label: "No environment" }];
const PRIORITY_OPTIONS = [...list(PRIORITIES), { value: "", label: "No priority" }];
const TYPE_OPTIONS: MultiOption[] = [{ value: "qa", label: "QA tasks" }, { value: "automation", label: "Automation" }];
const SPRINT_ROWS: Array<{ track: Track; label: string; allWord: string }> = [
  { track: "qa", label: "QA task sprints", allWord: "All QA task sprints" },
  { track: "automation", label: "Automation sprints", allWord: "All automation sprints" },
];

function ExportForm() {
  const { team, profile } = useTeam();
  const { sprints, chosen } = useSprintChoice();
  const toast = useToast();
  const { state, pathname } = useLocation();
  const navigate = useNavigate();
  const storeKey = `${profile.id}:${team.id}`;
  const sent = (state as ExportState | null)?.criteria;
  // Null until the person changes something: the page then follows the sprints chosen on the other pages.
  const [picked, setPicked] = useState<ExportCriteria | null>(() => sent ?? savedCriteria.get(storeKey) ?? null);
  const [problem, setProblem] = useState("");

  // Criteria from a task list count once; a browser reload or Back then does not bring them back.
  useEffect(() => {
    if (!sent) return;
    savedCriteria.set(storeKey, sent);
    void navigate(pathname, { replace: true, state: null });
  }, [sent, storeKey, navigate, pathname]);

  const c = picked ?? defaultCriteria(chosen("qa"), chosen("automation"), localToday());
  const { data, current, error, retry } = useExportData(team.id, c, sprints);

  if (!data) return error ? <StateView state="error" message={error} onRetry={retry} /> : <StateView state="loading" />;

  function set(patch: Partial<ExportCriteria>) {
    const next = { ...c, ...patch };
    savedCriteria.set(storeKey, next);
    setPicked(next);
    setProblem("");
  }

  const working = new Set([...data.tasks.map((t) => t.ownerId), ...data.capacity.map((r) => r.memberId)]);
  const people: MultiOption[] = data.owners
    .filter((o) => o.isMember || !o.active || working.has(o.memberId) || c.memberIds?.includes(o.memberId))
    .map((o) => ({ value: o.memberId, label: o.isYou ? `${o.name} (you)` : o.name, short: o.name }));
  for (const id of c.memberIds ?? []) if (!people.some((p) => p.value === id)) people.push({ value: id, label: "Unknown person" });
  const usedProjects = new Set(data.tasks.map((t) => t.projectId));
  const projects = data.projects.filter((p) => p.active || usedProjects.has(p.id) || p.id === c.projectId);

  const tasksOnly = c.what === "tasks";
  const summary = exportSummary(c, sprints, data);

  function download() {
    if (!data) return;
    if (!summary.count) return setProblem(summary.text);
    const rows = exportRows(c, sprints, data);
    const name = exportFileName(team.name, c, sprints, localToday());
    if (c.format === "xlsx") {
      saveFile(name, buildXlsx(rows, tasksOnly ? "Tasks" : "Capacity"), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    } else {
      saveFile(name, buildCsv(rows), "text/csv;charset=utf-8");
    }
    toast(`Downloaded ${name} (${tasksOnly ? plural(summary.count, "task", "tasks") : plural(summary.count, "row", "rows")}).`);
  }

  return (
    <form className="export-form" onSubmit={(e) => e.preventDefault()}>
      <Row label="Data">
        {() => <Segments name="what" options={[["tasks", "Tasks"], ["capacity", "Capacity"]]} value={c.what} onChange={(what) => set({ what })} />}
      </Row>
      <Row label="File type">
        {() => <Segments name="format" options={[["csv", "CSV"], ["xlsx", "Excel (.xlsx)"]]} value={c.format} onChange={(format) => set({ format })} />}
      </Row>
      {!tasksOnly && (
        <Row label="Months">
          {(id) => (
            <MultiSelect
              labelledBy={id} options={capacityMonths(sprints, localToday()).map((m) => ({ value: m, label: monthLabel(m) }))}
              value={c.months} allWord="All months" onChange={(months) => set({ months })}
            />
          )}
        </Row>
      )}
      {tasksOnly && SPRINT_ROWS.map(({ track, label, allWord }) => {
        const own = sprints.filter((s) => s.track === track);
        if (!own.length) return null;
        return (
          <Row label={label} key={track}>
            {(id) => (
              <MultiSelect
                labelledBy={id} options={own.map((s) => ({ value: s.id, label: sprintLabel(s), short: s.name }))} value={c.sprintIds} allWord={allWord}
                onChange={(ids) => set({ sprintIds: [...c.sprintIds.filter((x) => !own.some((s) => s.id === x)), ...ids] })}
              />
            )}
          </Row>
        );
      })}
      <AnyRow label="People" options={people} value={c.memberIds} allWord="Everyone" onChange={(memberIds) => set({ memberIds })} />
      {tasksOnly && (
        <>
          <Row label="Type">
            {(id) => (
              <MultiSelect
                labelledBy={id} options={TYPE_OPTIONS} value={c.tracks} allWord="QA tasks and automation"
                onChange={(tracks) => set({ tracks: tracks as Track[] })}
              />
            )}
          </Row>
          <AnyRow label="Status" options={STATUS_OPTIONS} value={c.statuses} allWord="Any status" onChange={(statuses) => set({ statuses })} />
          <AnyRow label="Environment" options={ENV_OPTIONS} value={c.environments} allWord="Any environment" onChange={(environments) => set({ environments })} />
          <AnyRow label="Priority" options={PRIORITY_OPTIONS} value={c.priorities} allWord="Any priority" onChange={(priorities) => set({ priorities })} />
          <Row label="More criteria">
            {() => (
              <>
                <div className="exp-more">
                  <label className="field">
                    <span>Project</span>
                    <select value={c.projectId} onChange={(e) => set({ projectId: e.target.value })}>
                      <option value="">Any project</option>
                      {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      {c.projectId && !projects.some((p) => p.id === c.projectId) && <option value={c.projectId}>Unknown project</option>}
                    </select>
                  </label>
                  <label className="field">
                    <span>Started from</span>
                    <input type="date" value={c.from} onChange={(e) => set({ from: e.target.value })} />
                  </label>
                  <label className="field">
                    <span>Started until</span>
                    <input type="date" value={c.to} onChange={(e) => set({ to: e.target.value })} />
                  </label>
                  <label className="field">
                    <span>Search</span>
                    <input
                      type="search" value={c.search} placeholder="Ticket, title, person, status, project, env, priority"
                      onChange={(e) => set({ search: e.target.value })}
                    />
                  </label>
                </div>
                <div className="exp-checks">
                  <label className="check">
                    <input type="checkbox" checked={c.offDays} onChange={(e) => set({ offDays: e.target.checked })} /> Include off days
                  </label>
                  <label className="check">
                    <input type="checkbox" checked={c.doneNoActual} onChange={(e) => set({ doneNoActual: e.target.checked })} /> Only done tasks without actual hours
                  </label>
                </div>
              </>
            )}
          </Row>
        </>
      )}
      <div className="exp-foot">
        <div>
          {/* The alert repeats the summary after an empty download, so only one of them shows it. */}
          <p className="exp-summary" role="status">{error || problem ? "" : current ? summary.text : "Counting..."}</p>
          <p className="form-error" role="alert">{error ?? problem}</p>
          <p className="hint exp-cols">Columns: {(tasksOnly ? TASK_COLUMNS : CAPACITY_COLUMNS).join(", ")}</p>
        </div>
        <div className="exp-actions">
          {error && <Button onClick={retry}>Try again</Button>}
          <Button variant="primary" disabled={!current} onClick={download}>{c.format === "xlsx" ? "Download Excel file" : "Download CSV"}</Button>
        </div>
      </div>
    </form>
  );
}

/** One line of the panel: the label on the left names the group; children get its id. */
function Row({ label, children }: { label: string; children: (labelId: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="exp-row" role="group" aria-labelledby={id}>
      <div className="exp-label"><span id={id}>{label}</span></div>
      <div className="exp-field">{children(id)}</div>
    </div>
  );
}

/** A choice where all is the same as any (null), so values that appear later are included too. */
function AnyRow<T extends string>({ label, options, value, allWord, onChange }: {
  label: string; options: MultiOption[]; value: T[] | null; allWord: string; onChange: (value: T[] | null) => void;
}) {
  return (
    <Row label={label}>
      {(id) => (
        <MultiSelect
          labelledBy={id} options={options} value={value ?? options.map((o) => o.value)} allWord={allWord}
          onChange={(next) => onChange(next.length === options.length ? null : next as T[])}
        />
      )}
    </Row>
  );
}

function Segments<T extends string>({ name, options, value, onChange }: {
  name: string; options: Array<[T, string]>; value: T; onChange: (value: T) => void;
}) {
  return (
    <div className="seg">
      {options.map(([v, label]) => (
        <label key={v}>
          <input type="radio" name={name} value={v} checked={value === v} onChange={() => onChange(v)} />
          <span>{label}</span>
        </label>
      ))}
    </div>
  );
}
