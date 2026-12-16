import { Link } from "react-router";
import type { Sprint } from "../lib/planning";

/** Shown above a list whose sprint is closed; nothing for an open sprint. */
export function ClosedBanner({ sprint, isAdmin, teamId }: { sprint: Sprint; isAdmin: boolean; teamId: string }) {
  if (!sprint.closed) return null;
  return (
    <div className="banner" role="note">
      <span><b>{sprint.name} is closed.</b> Tasks and capacity are read only.</span>
      {isAdmin && <Link to={`/t/${teamId}/sprints`}>Manage sprints</Link>}
    </div>
  );
}
