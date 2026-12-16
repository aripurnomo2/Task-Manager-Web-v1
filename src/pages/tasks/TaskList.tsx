import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { linkLabel, noteParts } from "../../lib/links";
import type { ListPref } from "../../lib/prefs";
import { startsOpen, type Block } from "../../lib/task-list";
import { dateRange, hoursOrDash } from "../../lib/task-format";
import { STATUSES, ENVS, type Env, type Owner, type Status, type Task } from "../../lib/work";
import { Button } from "../../ui/Button";
import { taskLabel } from "./TaskForm";
import type { InlineEdits } from "./useInlineEdits";

type Section = { heading?: ReactNode; blocks: Block[] };
/** The list a ticket page was opened from: its Back and breadcrumb return there. */
export type TicketFrom = "qa" | "automation" | "my-work" | "dashboard";
type Props = {
  sections: Section[];
  showOwner: boolean; owners: Map<string, Owner>; canEdit: (t: Task) => boolean;
  edits: InlineEdits; listPref: ListPref; teamId: string; from: TicketFrom; onEdit: (t: Task) => void;
};

export const STATUS_CLASS: Record<Status, string> = {
  Done: "done", "In Progress": "progress", Blocked: "blocked", "To Do": "todo", Pending: "pending",
};

export function StatusBadge({ status }: { status: Status | null }) {
  return <span className={`status status-${status ? STATUS_CLASS[status] : "none"}`}>{status ?? "No status"}</span>;
}

export function EnvCell({ env }: { env: Env | null }) {
  const idx = env ? ENVS.indexOf(env) : -1;
  if (idx < 0) return <span className="muted">No environment</span>;
  return (
    <span className="env">
      <span className="env-track" aria-hidden="true">{ENVS.map((e, i) => <i key={e} className={i <= idx ? "on" : undefined} />)}</span>
      {env}
    </span>
  );
}

export function LinkChip({ url }: { url: string }) {
  return (
    <a className="link-chip" href={url} target="_blank" rel="noopener noreferrer">
      {linkLabel(url)}<span className="vh"> (opens in a new tab)</span>
    </a>
  );
}

export function Notes({ text, className = "notes row-notes" }: { text: string; className?: string }) {
  return (
    <p className={className}>
      {noteParts(text).map((p, i) => ("url" in p ? <LinkChip key={i} url={p.url} /> : <Fragment key={i}>{p.text}</Fragment>))}
    </p>
  );
}

function loadOpen(key: string): Record<string, boolean> {
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(key) ?? "{}");
    return parsed && typeof parsed === "object" ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

export function TaskList({ sections, showOwner, owners, canEdit, edits, listPref, teamId, from, onEdit }: Props) {
  const navigate = useNavigate();
  const location = useLocation();
  const storeKey = `qa-open:${teamId}`;
  const [open, setOpen] = useState<Record<string, boolean>>(() => loadOpen(storeKey));
  const focusEdit = useRef<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const idBase = useId();
  const blocks = sections.flatMap((s) => s.blocks);

  useEffect(() => {
    try { sessionStorage.setItem(storeKey, JSON.stringify(open)); } catch { /* storage full or blocked */ }
  }, [storeKey, open]);

  // After Undo the row shows Edit again; focus it once it is rendered.
  useEffect(() => {
    if (!focusEdit.current) return;
    root.current?.querySelector<HTMLElement>(`[data-edit="${CSS.escape(focusEdit.current)}"]`)?.focus();
    focusEdit.current = null;
  });

  const isOpen = (b: Block) => open[b.key] ?? startsOpen(b, listPref, edits.changedIds);
  const setAll = (value: boolean) => setOpen(Object.fromEntries(blocks.map((b) => [b.key, value])));
  const toggle = (b: Block) => setOpen((o) => ({ ...o, [b.key]: !isOpen(b) }));
  const ownerOf = (t: Task) => owners.get(t.ownerId);

  // Opening a ticket stores the scroll position on this list's history entry first, so Back (history back) can return to it.
  function openTicket(e: React.MouseEvent<HTMLAnchorElement>, to: string) {
    if (e.button !== 0 || e.metaKey || e.altKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    const scrollY = Math.round(window.scrollY);
    const here = location.state && typeof location.state === "object" ? location.state : {};
    void Promise.resolve(navigate(location, { replace: true, state: { ...here, scrollY } }))
      .then(() => navigate(to, { state: { from, scrollY } }));
  }

  function ticketLink(code: string) {
    const to = `/t/${teamId}/ticket/${encodeURIComponent(code)}`;
    return <Link className="code" to={to} onClick={(e) => openTicket(e, to)}>{code}</Link>;
  }

  function undo(id: string) {
    edits.undo(id);
    focusEdit.current = id;
  }

  function actions(t: Task) {
    const label = taskLabel(t);
    if (!canEdit(t)) {
      return ownerOf(t)?.isYou ? null : <span className="vh">Read only, owned by {ownerOf(t)?.name ?? "someone else"}</span>;
    }
    if (edits.changedIds.has(t.id)) {
      return (
        <>
          <Button small variant="blue" pending={edits.saving} onClick={() => void edits.saveRow(t.id)}>Save{" "}<span className="vh">{label}</span></Button>
          <Button small className="btn-quiet" disabled={edits.saving} onClick={() => undo(t.id)}>Undo{" "}<span className="vh">{`changes to ${label}`}</span></Button>
        </>
      );
    }
    return <Button small data-edit={t.id} aria-label={`Edit ${label}`} onClick={() => onEdit(t)}>Edit</Button>;
  }

  function row(t: Task) {
    const label = taskLabel(t);
    const editable = canEdit(t);
    const p = edits.pending.get(t.id);
    const status = p?.status !== undefined ? p.status : t.status;
    const actual = p?.actual !== undefined ? p.actual : t.actualHours === null ? "" : String(t.actualHours);
    const owner = ownerOf(t);
    return (
      <li key={t.id} className={edits.changedIds.has(t.id) ? "is-changed" : undefined}>
        <div className="row">
          {showOwner && <span className="c-owner">{owner?.name ?? ""}{owner?.isYou && <> <span className="tag tag-own">You</span></>}</span>}
          <span className="c-env">{t.isOffDay ? <span className="muted">Day off</span> : <EnvCell env={t.environment} />}</span>
          <span className="c-status">
            {editable ? (
              <>
                <label className="cell-label" htmlFor={`st-${t.id}`}>Status{" "}<span className="vh">{`of ${label}`}</span></label>
                <select id={`st-${t.id}`} value={status ?? ""} onChange={(e) => edits.setStatus(t.id, (e.target.value || null) as Status | null)}>
                  {t.status === null && <option value="">No status</option>}
                  {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </>
            ) : <StatusBadge status={t.status} />}
          </span>
          <span className="c-prio"><span className="cell-label">Priority </span>{t.priority ?? "–"}</span>
          <span className="c-dates">{dateRange(t.startDate, t.endDate)}</span>
          <span className="c-hours">
            {editable && !t.isOffDay ? (
              <>
                <span className="cell-label">Est</span>{hoursOrDash(t.estHours)} <span aria-hidden="true">/</span>{" "}
                <label className="cell-label" htmlFor={`ac-${t.id}`}>Actual{" "}<span className="vh">{`hours for ${label}`}</span></label>
                <input
                  id={`ac-${t.id}`} className="actual-input" type="number" min="0" step="0.5" inputMode="decimal"
                  value={actual} aria-invalid={edits.invalidIds.has(t.id) || undefined}
                  onChange={(e) => edits.setActual(t.id, e.target.value, e.target.validity.badInput)}
                  // React skips onChange when the value stays "" (a number input with badInput reports ""), so read the input event too.
                  onInput={(e) => edits.setActual(t.id, e.currentTarget.value, e.currentTarget.validity.badInput)}
                />
              </>
            ) : (
              <><span className="cell-label">Est / actual (h)</span>{hoursOrDash(t.estHours)} / {hoursOrDash(t.actualHours)}</>
            )}
          </span>
          <span className="c-act">{actions(t)}</span>
        </div>
        {t.notes && <Notes text={t.notes} />}
      </li>
    );
  }

  function block(b: Block, index: number) {
    const expanded = isOpen(b);
    const rowsId = `${idBase}-rows-${index}`;
    const what = b.kind === "offday" ? "off day" : b.kind === "noticket" ? "tasks without a ticket" : b.code;
    const ticket =
      b.kind === "offday" ? <span className="code">Off day</span>
      : b.kind === "noticket" || !b.code ? <span className="ticket-name">No ticket</span>
      : ticketLink(b.code);
    const title =
      b.kind === "offday" ? <span className="muted">Days off, 0 hours</span>
      : b.kind === "noticket" ? <span className="muted">Imported without a ticket</span>
      : b.title ? <span className="title">{b.title}</span> : <span className="title muted">No title</span>;
    const onHeadClick = (e: React.MouseEvent) => {
      if ((e.target as HTMLElement).closest("a, button, input, select, label")) return;
      toggle(b);
    };
    return (
      <article key={b.key} className={`tgroup${expanded ? "" : " is-collapsed"}`}>
        {/* The whole header is a click target for mouse users; the toggle button is the keyboard route. */}
        <div className="tg-head" onClick={onHeadClick}>
          <div className="tg-title">
            <button type="button" className="tg-toggle" aria-expanded={expanded} aria-controls={rowsId} onClick={() => toggle(b)}>
              <span className="vh">Tasks for {what}</span>
            </button>
            {ticket}{title}
          </div>
          <div className="tg-side">
            {b.kind !== "offday" && (b.projects.length > 0 ? <span>{b.projects.join(", ")}</span> : <span className="muted">No project</span>)}
            {b.links.length > 0 && <span className="links">{b.links.map((u) => <LinkChip key={u} url={u} />)}</span>}
          </div>
          {!expanded && (
            <div className="tg-summary">
              {b.tasks.map((t) => {
                // A row that is no longer editable (its sprint closed) shows what is saved, not an edit it cannot save.
                const p = canEdit(t) ? edits.pending.get(t.id) : undefined;
                return (
                  <div key={t.id} className="tg-mini">
                    {showOwner && <span className="c-owner">{ownerOf(t)?.name ?? ""}</span>}
                    <span>{t.isOffDay ? <span className="muted">Day off</span> : <EnvCell env={t.environment} />}</span>
                    <span><StatusBadge status={p?.status !== undefined ? p.status : t.status} /></span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        <ul className="rows" id={rowsId} hidden={!expanded}>{b.tasks.map(row)}</ul>
      </article>
    );
  }

  let index = 0;
  return (
    <div ref={root} className={`task-list${showOwner ? "" : " no-owner"}`}>
      <div className="group-tools">
        <Button small className="btn-quiet" onClick={() => setAll(true)}>Expand all</Button>
        <Button small className="btn-quiet" onClick={() => setAll(false)}>Collapse all</Button>
      </div>
      <div className="list-head" aria-hidden="true">
        {showOwner && <span className="c-owner">Owner</span>}
        <span>Environment</span><span>Status</span><span>Priority</span><span>Dates</span><span className="c-hours">Est / actual (h)</span><span />
      </div>
      {sections.map((s, si) => (
        <section key={si} className="list-section">
          {s.heading}
          {s.blocks.map((b) => block(b, index++))}
        </section>
      ))}
    </div>
  );
}
