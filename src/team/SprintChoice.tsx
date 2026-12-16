import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { friendlyError } from "../lib/errors";
import { listProjects, listSprints, workCounts, type Project, type Sprint, type Track, type WorkCount } from "../lib/planning";
import { supabase } from "../lib/supabase";
import { useTeam } from "./TeamContext";

export type SprintChoiceValue = {
  /** All tracks, newest start first. */
  sprints: Sprint[];
  chosen: (track: Track) => Sprint | null;
  choose: (track: Track, sprintId: string) => void;
  /** Sprints and counts. */
  reload: () => Promise<void>;
  /** Null while loading or when the team has no sprint. */
  openCounts: { qa: number; automation: number; mine: number } | null;
  refreshCounts: () => Promise<void>;
  /** Message of the last failed sprint load; cleared by the next successful load. */
  error: string | null;
  /** False until the first sprint load has finished, with or without an error. */
  loaded: boolean;
};

const SprintChoiceContext = createContext<SprintChoiceValue | null>(null);

const key = (teamId: string, track: Track) => `qa-sprint:${teamId}:${track}`;

function readStored(teamId: string, track: Track): string | null {
  try {
    return sessionStorage.getItem(key(teamId, track));
  } catch {
    return null;
  }
}

type Counts = { rows: WorkCount[]; projects: Project[] };

/** Owns the sprint chosen per track (kept in session storage) and the sidebar "open" counts. */
export function SprintChoiceProvider({ children }: { children: ReactNode }) {
  const { team } = useTeam();
  const teamId = team.id;
  const [sprints, setSprints] = useState<Sprint[]>([]);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sprintSeq = useRef(0);
  const countSeq = useRef(0);
  const [picks, setPicks] = useState(0);
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);

  const loadCounts = useCallback(async () => {
    const mine = ++countSeq.current;
    try {
      const [rows, projects] = await Promise.all([workCounts(supabase, teamId), listProjects(supabase, teamId)]);
      if (live.current && mine === countSeq.current) setCounts({ rows, projects });
    } catch {
      // The sidebar just shows no counts; the pages report their own load errors.
    }
  }, [teamId]);

  const reload = useCallback(async () => {
    const mine = ++sprintSeq.current;
    try {
      const list = await listSprints(supabase, teamId);
      if (live.current && mine === sprintSeq.current) { setSprints(list); setError(null); }
    } catch (e) {
      // Keep the last known list; pages show the error with Try again.
      if (live.current && mine === sprintSeq.current) setError(friendlyError(e));
    }
    if (live.current && mine === sprintSeq.current) setLoaded(true);
    await loadCounts();
  }, [teamId, loadCounts]);

  useEffect(() => {
    void Promise.resolve().then(reload);
  }, [reload]);

  const chosen = useCallback((track: Track): Sprint | null => {
    void picks;
    const list = sprints.filter((s) => s.track === track);
    const stored = readStored(teamId, track);
    return list.find((s) => s.id === stored) ?? list.find((s) => s.isActive) ?? list[0] ?? null;
  }, [sprints, teamId, picks]);

  const choose = useCallback((track: Track, sprintId: string) => {
    try {
      sessionStorage.setItem(key(teamId, track), sprintId);
    } catch {
      // Private mode: the choice lasts until reload.
    }
    setPicks((n) => n + 1);
  }, [teamId]);

  const openCounts = useMemo(() => {
    if (!loaded || !counts || sprints.length === 0) return null;
    const off = new Set(counts.projects.filter((p) => p.name.toLowerCase() === "offday").map((p) => p.id));
    const qa = chosen("qa")?.id;
    const auto = chosen("automation")?.id;
    const open = (sprintId: string | undefined, own: boolean) =>
      sprintId === undefined ? 0 : counts.rows
        .filter((r) => r.sprintId === sprintId && (!own || r.ownerId === team.memberId) && !(r.projectId && off.has(r.projectId)))
        .reduce((sum, r) => sum + r.notDone, 0);
    return { qa: open(qa, false), automation: open(auto, false), mine: open(qa, true) + open(auto, true) };
  }, [loaded, counts, sprints, chosen, team.memberId]);

  const value = useMemo<SprintChoiceValue>(
    () => ({ sprints, chosen, choose, reload, openCounts, refreshCounts: loadCounts, error, loaded }),
    [sprints, chosen, choose, reload, openCounts, loadCounts, error, loaded],
  );

  return <SprintChoiceContext.Provider value={value}>{children}</SprintChoiceContext.Provider>;
}

export function useSprintChoice(): SprintChoiceValue {
  const value = useContext(SprintChoiceContext);
  if (!value) throw new Error("useSprintChoice needs a SprintChoiceProvider above it.");
  return value;
}
