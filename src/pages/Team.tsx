import { useCallback, useEffect, useState } from "react";
import { friendlyError } from "../lib/errors";
import { listInvites, listPeople, type PendingInvite, type Person } from "../lib/people";
import { listProjects, workCounts, type Project } from "../lib/planning";
import { supabase } from "../lib/supabase";
import { accessWords } from "../lib/teams";
import { useTeam } from "../team/TeamContext";
import { PageHeader } from "../ui/PageHeader";
import { StateView } from "../ui/StateView";
import { useToast } from "../ui/Toast";
import { useDocumentTitle } from "../ui/useDocumentTitle";
import { InviteForm } from "./team/InviteForm";
import { PendingInvites } from "./team/PendingInvites";
import { People } from "./team/People";
import { Projects } from "./team/Projects";
import { TeamName } from "./team/TeamName";

type Data = {
  people: Person[];
  invites: PendingInvite[];
  projects: Project[];
  taskCounts: Map<string, number>;
  projectCounts: Map<string, number>;
};

export function Team() {
  const { team } = useTeam();
  const toast = useToast();
  useDocumentTitle(`Team - ${team.name} - QA Task Manager`);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const fetchAll = useCallback(async (): Promise<Data> => {
    const [people, invites, projects, counts] = await Promise.all([
      listPeople(supabase, team.id),
      team.isAdmin ? listInvites(supabase, team.id) : Promise.resolve([]),
      listProjects(supabase, team.id),
      workCounts(supabase, team.id),
    ]);
    const taskCounts = new Map<string, number>();
    const projectCounts = new Map<string, number>();
    for (const c of counts) {
      taskCounts.set(c.ownerId, (taskCounts.get(c.ownerId) ?? 0) + c.total);
      if (c.projectId) {
        const key = `${c.projectId}|${c.track}`;
        projectCounts.set(key, (projectCounts.get(key) ?? 0) + c.total);
      }
    }
    return { people, invites, projects, taskCounts, projectCounts };
  }, [team.id, team.isAdmin]);

  useEffect(() => {
    let live = true;
    fetchAll().then(
      (d) => { if (live) { setData(d); setError(null); } },
      (e) => { if (live) setError(friendlyError(e)); },
    );
    return () => { live = false; };
  }, [fetchAll, attempt]);

  const refresh = useCallback(async () => {
    try {
      setData(await fetchAll());
    } catch (e) {
      toast(friendlyError(e));
    }
  }, [fetchAll, toast]);

  return (
    <>
      <PageHeader
        crumbs={[{ label: team.name, to: `/t/${team.id}` }, { label: "Team" }]}
        title="Team"
        description={`People in ${team.name} and the projects they log work against. You are ${accessWords(team)}.${team.isAdmin ? "" : " Only admins can change this page."}`}
      />
      {team.isAdmin && <TeamName />}
      {data ? (
        <>
          <People people={data.people} invites={data.invites} taskCounts={data.taskCounts} onChanged={refresh} />
          {team.isAdmin && <PendingInvites invites={data.invites} onChanged={refresh} />}
          {team.isAdmin && <InviteForm people={data.people} invites={data.invites} onChanged={refresh} />}
          <Projects projects={data.projects} counts={data.projectCounts} onChanged={refresh} />
        </>
      ) : error ? (
        <StateView state="error" message={error} onRetry={() => { setError(null); setAttempt((n) => n + 1); }} />
      ) : (
        <StateView state="loading" />
      )}
    </>
  );
}
