import { describe, expect, it } from "vitest";
import type { MyTeam } from "../lib/teams";
import { nextRouteAfterAuth } from "./next-route";

const team = (id: string): MyTeam => ({ id, name: id, people: 1, isAdmin: false, isMember: true });

describe("nextRouteAfterAuth", () => {
  it("sends a held invite to Choose a team, even with one team", () => {
    expect(nextRouteAfterAuth([team("a")], "AB12CD34EF56")).toBe("/teams?invite=AB12CD34EF56");
  });
  it("opens the only team", () => {
    expect(nextRouteAfterAuth([team("a")], null)).toBe("/t/a");
  });
  it("lists teams when there are none or several", () => {
    expect(nextRouteAfterAuth([], null)).toBe("/teams");
    expect(nextRouteAfterAuth([team("a"), team("b")], null)).toBe("/teams");
  });
});
