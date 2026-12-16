import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { friendlyError, UserError } from "../../lib/errors";
import { supabase } from "../../lib/supabase";
import { plural } from "../../lib/task-format";
import { saveInlineEdits, type InlineEdit, type Status, type Task } from "../../lib/work";
import { useToast } from "../../ui/Toast";
import { useUnsavedChanges } from "../../ui/unsaved";
import { taskLabel } from "./TaskForm";

export type Pending = { status?: Status | null; actual?: string };
export type InlineEdits = {
  pending: Map<string, Pending>; // actual is the raw input text
  changedIds: Set<string>; count: number; invalidIds: Set<string>;
  setStatus(id: string, status: Status | null): void; setActual(id: string, text: string, badInput: boolean): void;
  undo(id: string): void; saveRow(id: string): Promise<void>; saveAll(): Promise<void>; discardAll(): void;
  error: string | null; saving: boolean;
};

const parseActual = (text: string): number | null => (text.trim() === "" ? null : Number(text));
const isBad = (text: string, badInput: boolean) => {
  const n = parseActual(text);
  return badInput || (n !== null && (!Number.isFinite(n) || n < 0));
};

export function useInlineEdits(tasks: Task[], opts: { onSaved: () => Promise<void> }): InlineEdits {
  const toast = useToast();
  const [pending, setPending] = useState<Map<string, Pending>>(new Map());
  const [bad, setBad] = useState<Set<string>>(new Set());
  const [invalid, setInvalid] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const onSaved = useRef(opts.onSaved);
  useEffect(() => { onSaved.current = opts.onSaved; });

  const byId = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);

  const changedIds = useMemo(() => {
    const ids = new Set<string>();
    for (const [id, p] of pending) {
      const t = byId.get(id);
      if (!t) continue;
      const statusChanged = p.status !== undefined && p.status !== t.status;
      const actualChanged = p.actual !== undefined && (bad.has(id) || parseActual(p.actual) !== t.actualHours);
      if (statusChanged || actualChanged) ids.add(id);
    }
    return ids;
  }, [pending, bad, byId]);
  const count = changedIds.size;
  useUnsavedChanges(count > 0);

  const patch = useCallback((id: string, change: Pending) => {
    setPending((m) => new Map(m).set(id, { ...m.get(id), ...change }));
    setError(null);
  }, []);
  const drop = useCallback((ids: Iterable<string>) => {
    const gone = new Set(ids);
    const without = <T,>(s: Set<T>) => new Set([...s].filter((x) => !gone.has(x as string)));
    setPending((m) => new Map([...m].filter(([id]) => !gone.has(id))));
    setBad(without);
    setInvalid(without);
  }, []);

  // Remove only the fields that still hold the value that was saved.
  const settle = useCallback((sent: Map<string, Pending>) => {
    const keptActual = new Set<string>();
    setPending((m) => {
      const next = new Map(m);
      for (const [id, was] of sent) {
        const now = m.get(id);
        if (!now) continue;
        const rest: Pending = { ...now };
        if (was.status !== undefined && now.status === was.status) delete rest.status;
        if (was.actual !== undefined && now.actual === was.actual) delete rest.actual;
        else if (now.actual !== undefined) keptActual.add(id);
        if (rest.status === undefined && rest.actual === undefined) next.delete(id); else next.set(id, rest);
      }
      return next;
    });
    // Runs after the updater above has been applied by React; the sets below follow the same ids.
    setBad((s) => new Set([...s].filter((id) => !sent.has(id) || keptActual.has(id))));
    setInvalid((s) => new Set([...s].filter((id) => !sent.has(id) || keptActual.has(id))));
  }, []);

  const setStatus = useCallback((id: string, status: Status | null) => patch(id, { status }), [patch]);
  const setActual = useCallback((id: string, text: string, badInput: boolean) => {
    patch(id, { actual: text });
    setBad((s) => { const n = new Set(s); if (badInput) n.add(id); else n.delete(id); return n; });
    setInvalid((s) => { const n = new Set(s); n.delete(id); return n; });
  }, [patch]);
  const undo = useCallback((id: string) => { drop([id]); setError(null); }, [drop]);
  const discardAll = useCallback(() => { drop(pending.keys()); setError(null); toast("Changes discarded."); }, [drop, pending, toast]);

  const run = useCallback(async (ids: string[], done: string) => {
    if (lock.current || ids.length === 0) return;
    const badIds = ids.filter((id) => {
      const p = pending.get(id);
      return p?.actual !== undefined && isBad(p.actual, bad.has(id));
    });
    if (badIds.length > 0) {
      setInvalid(new Set(badIds));
      setError(`Actual hours must be 0 or more. Fix the highlighted ${badIds.length === 1 ? "field" : "fields"}, then save.`);
      document.getElementById(`ac-${badIds[0]}`)?.focus();
      return;
    }
    const edits: InlineEdit[] = ids.map((id) => {
      const p = pending.get(id) ?? {};
      const t = byId.get(id)!;
      const edit: InlineEdit = { id };
      if (p.status !== undefined && p.status !== t.status) edit.status = p.status;
      if (p.actual !== undefined && parseActual(p.actual) !== t.actualHours) edit.actualHours = parseActual(p.actual);
      return edit;
    });
    // What was sent; edits made while the request runs are not in it and must survive.
    const sent = new Map(ids.map((id) => [id, { ...pending.get(id) }]));
    lock.current = true;
    setSaving(true);
    setError(null);
    try {
      await saveInlineEdits(supabase, edits);
      settle(sent);
      toast(done);
    } catch (e) {
      setError(friendlyError(e));
      if (!(e instanceof UserError)) { lock.current = false; setSaving(false); return; }
    }
    try { await onSaved.current(); } catch { /* the page shows its own load error */ }
    lock.current = false;
    setSaving(false);
  }, [pending, bad, byId, settle, toast]);

  const saveRow = useCallback((id: string) => {
    const t = byId.get(id);
    return run(changedIds.has(id) ? [id] : [], t ? `Saved ${taskLabel(t)}.` : "Saved.");
  }, [run, changedIds, byId]);
  const saveAll = useCallback(() => run([...changedIds], `Changes saved: ${plural(changedIds.size, "task", "tasks")}.`), [run, changedIds]);

  return { pending, changedIds, count, invalidIds: invalid, setStatus, setActual, undo, saveRow, saveAll, discardAll, error, saving };
}
