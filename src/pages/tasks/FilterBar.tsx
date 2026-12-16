import { useEffect, useId, useRef } from "react";
import { EMPTY_FILTERS, SORTS, moreFilterCount, type Filters, type SortKey } from "../../lib/task-list";
import { ENVS, PRIORITIES, STATUSES, type Env, type Priority, type Status } from "../../lib/work";
import { Button } from "../../ui/Button";

type Option = { value: string; label: string };
type Props = {
  filters: Filters;
  onChange: (patch: Partial<Filters>) => void;
  /** Everyone who can be picked in Member, sorted by name. */
  members: Option[];
  projects: Option[];
  open: boolean;
  onToggle: () => void;
};

const KEYS = Object.keys(EMPTY_FILTERS) as Array<keyof Filters>;

/** Reads the saved filters, keeping only known keys with the right type. */
export function readFilters(key: string): Filters {
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (!raw || typeof raw !== "object") return { ...EMPTY_FILTERS };
    const saved = raw as Record<string, unknown>;
    const out = { ...EMPTY_FILTERS } as Record<string, unknown>;
    for (const k of KEYS) if (typeof saved[k] === typeof EMPTY_FILTERS[k]) out[k] = saved[k];
    if (!SORTS.some((s) => s.key === out.sort)) out.sort = EMPTY_FILTERS.sort;
    return out as Filters;
  } catch {
    return { ...EMPTY_FILTERS };
  }
}

export function saveFilters(key: string, filters: Filters): void {
  try {
    sessionStorage.setItem(key, JSON.stringify(filters));
  } catch {
    // Storage blocked: the filters last until the page closes.
  }
}

function Select({ label, value, any, options, onChange }: {
  label: string; value: string; any?: string; options: Option[]; onChange: (value: string) => void;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {any !== undefined && <option value="">{any}</option>}
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}

const list = (values: readonly string[]): Option[] => values.map((v) => ({ value: v, label: v }));

/** Search, Member, Status and Sort by, plus the More filters panel. Every change applies at once. */
export function FilterBar({ filters: f, onChange, members, projects, open, onToggle }: Props) {
  const panelId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const opened = useRef(false);
  const more = moreFilterCount(f);

  // Opening the panel moves focus to its first field, as in the preview.
  useEffect(() => {
    if (open && opened.current) panel.current?.querySelector("select")?.focus();
    opened.current = false;
  }, [open]);

  return (
    <>
      <form className="toolbar" role="search" onSubmit={(e) => e.preventDefault()}>
        <label className="field search">
          <span>Search</span>
          <input
            type="search" value={f.search} placeholder="Ticket, title, person, status, project, env, priority"
            onChange={(e) => onChange({ search: e.target.value })}
          />
        </label>
        <Select label="Member" value={f.memberId} any="Everyone" options={members} onChange={(memberId) => onChange({ memberId })} />
        <Select label="Status" value={f.status} any="Any status" options={list(STATUSES)} onChange={(status) => onChange({ status: status as Status | "" })} />
        <Select
          label="Sort by" value={f.sort} options={SORTS.map((s) => ({ value: s.key, label: s.label }))}
          onChange={(sort) => onChange({ sort: sort as SortKey })}
        />
        <Button aria-expanded={open} aria-controls={panelId} onClick={() => { opened.current = !open; onToggle(); }}>
          More filters <span className="badge-count" hidden={more === 0}>{more}</span>
        </Button>
      </form>
      <div className="filter-panel" id={panelId} ref={panel} hidden={!open}>
        <Select label="Project" value={f.projectId} any="Any project" options={projects} onChange={(projectId) => onChange({ projectId })} />
        <Select label="Environment" value={f.environment} any="Any environment" options={list(ENVS)} onChange={(environment) => onChange({ environment: environment as Env | "" })} />
        <Select label="Priority" value={f.priority} any="Any priority" options={list(PRIORITIES)} onChange={(priority) => onChange({ priority: priority as Priority | "" })} />
        <label className="field">
          <span>Started from</span>
          <input type="date" value={f.from} onChange={(e) => onChange({ from: e.target.value })} />
        </label>
        <label className="field">
          <span>Started until</span>
          <input type="date" value={f.to} onChange={(e) => onChange({ to: e.target.value })} />
        </label>
        <label className="check">
          <input type="checkbox" checked={f.onlyMine} onChange={(e) => onChange({ onlyMine: e.target.checked })} /> Only my tasks
        </label>
        <label className="check">
          <input type="checkbox" checked={f.doneNoActual} onChange={(e) => onChange({ doneNoActual: e.target.checked })} /> Done without actual hours
        </label>
      </div>
    </>
  );
}
