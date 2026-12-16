import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Link, useLocation } from "react-router";
import { friendlyError } from "../../lib/errors";
import type { Track } from "../../lib/planning";
import { plural } from "../../lib/task-format";
import { supabase } from "../../lib/supabase";
import { listOwners, listProjectDetails, listTasks, type Owner, type ProjectDetail, type Task } from "../../lib/work";
import { useSprintChoice } from "../../team/SprintChoice";
import { useTeam } from "../../team/TeamContext";
import { Button } from "../../ui/Button";
import { StateBlock } from "../../ui/StateView";
import { useToast } from "../../ui/Toast";
import { useDiscardGuard } from "../../ui/unsaved";
import { useInlineEdits, type InlineEdits } from "./useInlineEdits";

export type TaskData = { tasks: Task[]; owners: Owner[]; projects: ProjectDetail[] };

/**
 * The tasks, owners and projects of one task page. A newer request wins over an older one; a list already on screen stays
 * when a reload fails (toast) and only a first load turns into the error state. Data belongs to the sprints it was loaded
 * for, so after a sprint change the page shows loading, not the old list.
 */
export function useTaskData(teamId: string, q: { sprintIds: string[]; track?: Track; ownerId?: string }) {
  const { reload } = useSprintChoice();
  const toast = useToast();
  const sprintKey = q.sprintIds.join(",");
  const { track, ownerId } = q;
  const [loaded, setLoaded] = useState<{ key: string; data: TaskData } | null>(null);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);
  const seq = useRef(0);
  const live = useRef(true);
  const shown = useRef<string | null>(null);

  useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const query = { sprintIds: sprintKey ? sprintKey.split(",") : [], ...(track && { track }), ...(ownerId && { ownerId }) };
      const [tasks, owners, projects] = await Promise.all([
        listTasks(supabase, teamId, query),
        listOwners(supabase, teamId),
        listProjectDetails(supabase, teamId),
      ]);
      if (!live.current || mine !== seq.current) return;
      setLoaded({ key: sprintKey, data: { tasks, owners, projects } });
      setFailed(null);
      shown.current = sprintKey;
    } catch (e) {
      if (!live.current || mine !== seq.current) return;
      if (shown.current === sprintKey) toast(friendlyError(e));
      else setFailed({ key: sprintKey, message: friendlyError(e) });
    }
  }, [teamId, sprintKey, track, ownerId, toast]);

  useEffect(() => {
    // Deferred a tick so the effect itself does not set state.
    void Promise.resolve().then(load);
  }, [load]);

  // After any save, delete or refusal: the list, the sprints (one may have closed) and, through reload, the sidebar counts.
  const refresh = useCallback(async () => {
    await Promise.all([load(), reload()]);
  }, [load, reload]);
  const retry = useCallback(() => {
    setFailed(null);
    void load();
  }, [load]);

  return {
    data: loaded?.key === sprintKey ? loaded.data : null,
    loadError: failed?.key === sprintKey ? failed.message : null,
    refresh, retry,
  };
}

/** Inline edits over the rows the person may change, and the guard that asks before the view moves away from them. */
export function useListEdits(tasks: Task[], canEdit: (t: Task) => boolean, onSaved: () => Promise<void>) {
  // Only rows the person may change take part, so a sprint that closes drops them.
  const editable = useMemo(() => tasks.filter(canEdit), [tasks, canEdit]);
  const edits = useInlineEdits(editable, { onSaved });
  const guard = useDiscardGuard({
    title: "Discard unsaved changes?",
    body: `You have ${plural(edits.count, "unsaved change", "unsaved changes")}. They will be lost.`,
    confirmLabel: "Discard changes",
    destructive: true,
  });
  return { edits, guard };
}

/** Right side of the work bar: Add new task, or with two or more changed rows the unsaved count, Discard all and Save all. */
export function BarActions({ edits, add, hide }: { edits: InlineEdits; add: ReactNode; hide?: boolean }) {
  if (hide) return null;
  if (edits.count < 2) return add ? <div className="work-actions">{add}</div> : null;
  return (
    <div className="work-actions">
      <span className="pending-note" role="status">{plural(edits.count, "unsaved change", "unsaved changes")}</span>
      <Button disabled={edits.saving} onClick={edits.discardAll}>Discard all</Button>
      <Button variant="primary" pending={edits.saving} onClick={() => void edits.saveAll()}>Save all</Button>
    </div>
  );
}

/**
 * The scroll position this history entry holds (state.scrollY, stored when a ticket was opened from the list), read once
 * per mount. Keep it where sprint or type changes do not remount it, and pass it to useScrollWhenReady.
 */
export function useReturnScroll(): RefObject<number | null> {
  const { state } = useLocation();
  const y: unknown = state && typeof state === "object" ? (state as { scrollY?: unknown }).scrollY : undefined;
  return useRef(typeof y === "number" && y > 0 ? y : null);
}

/** Scrolls back to the returned position once the list is on screen (not before, the page is short while it loads), and only once. */
export function useScrollWhenReady(targetRef: RefObject<number | null>, ready: boolean) {
  useEffect(() => {
    if (!ready || targetRef.current === null) return;
    const y = targetRef.current;
    targetRef.current = null;
    window.scrollTo(0, y);
  }, [ready, targetRef]);
}

const SPRINT_WORD: Record<Track, string> = { qa: "sprint", automation: "automation sprint" };

/** A type of work without any sprint yet: admins get a link to create one, others are told to ask an admin. */
export function NoSprintState({ track }: { track: Track }) {
  const { team } = useTeam();
  const word = SPRINT_WORD[track];
  return (
    <StateBlock
      title={`This team has no ${word} yet`}
      body={team.isAdmin ? `Create the first ${word}, then everyone can add tasks to it.` : `Ask a team admin to create the first ${word}.`}
      action={team.isAdmin ? <Link className="btn btn-primary" to={`/t/${team.id}/sprints`}>Create {word}</Link> : undefined}
    />
  );
}
