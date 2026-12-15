import type { MyTeam } from "../lib/teams";

/** Where to go once the visitor is signed in: a held invite first, then the only team, else Choose a team. */
export function nextRouteAfterAuth(teams: MyTeam[], invite: string | null): string {
  if (invite) return `/teams?invite=${encodeURIComponent(invite)}`;
  if (teams.length === 1) return `/t/${teams[0].id}`;
  return "/teams";
}
