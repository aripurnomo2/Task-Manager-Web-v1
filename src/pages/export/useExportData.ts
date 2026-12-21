import { useCallback, useEffect, useRef, useState } from "react";
import { listCapacityMonths } from "../../lib/capacity";
import { friendlyError } from "../../lib/errors";
import { sprintsToRead, type ExportCriteria, type ExportData } from "../../lib/export";
import type { Sprint } from "../../lib/planning";
import { supabase } from "../../lib/supabase";
import { listOwners, listProjectDetails, listTasks, type ProjectDetail } from "../../lib/work";

type Loaded = ExportData & { projects: ProjectDetail[] };

/**
 * The tasks of the chosen sprints, or the capacity of the chosen months. Only another sprint, month or kind of data reads
 * again; the newest request wins. `data` stays while a newer choice loads, `current` says whether it belongs to it.
 */
export function useExportData(teamId: string, c: ExportCriteria, sprints: Sprint[]) {
  const sprintIds = sprintsToRead(c, sprints).map((s) => s.id).sort().join(",");
  const months = c.what === "capacity" ? [...c.months].sort().join(",") : "";
  const key = `${c.what}|${sprintIds}|${months}`;
  const [loaded, setLoaded] = useState<{ key: string; data: Loaded } | null>(null);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);
  const seq = useRef(0);
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    const list = (joined: string) => (joined ? joined.split(",") : []);
    try {
      const [tasks, owners, projects, capacity] = await Promise.all([
        listTasks(supabase, teamId, { sprintIds: list(sprintIds) }),
        listOwners(supabase, teamId),
        listProjectDetails(supabase, teamId),
        months ? listCapacityMonths(supabase, teamId, list(months)) : Promise.resolve([]),
      ]);
      if (!live.current || mine !== seq.current) return;
      setLoaded({ key, data: { tasks, owners, projects, capacity } });
      setFailed(null);
    } catch (e) {
      if (live.current && mine === seq.current) setFailed({ key, message: friendlyError(e) });
    }
  }, [teamId, key, sprintIds, months]);

  useEffect(() => {
    // Deferred a tick so the effect itself does not set state.
    void Promise.resolve().then(load);
  }, [load]);

  const retry = useCallback(() => {
    setFailed(null);
    void load();
  }, [load]);

  const current = loaded?.key === key;
  return { data: loaded?.data ?? null, current, error: !current && failed?.key === key ? failed.message : null, retry };
}
