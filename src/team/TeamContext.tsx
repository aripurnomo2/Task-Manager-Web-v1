import { createContext, useContext } from "react";
import type { Profile } from "../lib/profile";
import type { Membership } from "../lib/teams";

export type TeamValue = { team: Membership; profile: Profile; reload: () => Promise<void> };

export const TeamContext = createContext<TeamValue | null>(null);

/** The open team and the signed-in person, for every page under /t/:teamId. */
export function useTeam(): TeamValue {
  const value = useContext(TeamContext);
  if (!value) throw new Error("useTeam needs a TeamLayout above it.");
  return value;
}
