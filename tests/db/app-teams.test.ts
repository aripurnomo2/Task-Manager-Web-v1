import { describe, expect, it } from "vitest";
import { UserError } from "../../src/lib/errors";
import { acceptInvite, createTeam, declineInvite, getMembership, listMyTeams, viewInvite } from "../../src/lib/teams";
import { anonClient, invite, newUser, seedMember, seedTeam, service } from "./helpers";

describe("teams module", () => {
  it("creates a team and lists it", async () => {
    const u = await newUser("owner");
    const id = await createTeam(u.client, "  Billing QA  ");
    expect(await listMyTeams(u.client)).toEqual([
      { id, name: "Billing QA", people: 1, isAdmin: true, isMember: true },
    ]);
    expect(await getMembership(u.client, id)).toMatchObject({ id, name: "Billing QA", isAdmin: true, memberId: expect.any(String) });
  });

  it("treats a team id that is not a UUID as no membership", async () => {
    const u = await newUser("badid");
    expect(await getMembership(u.client, "not-a-uuid")).toBeNull();
  });

  it("treats a malformed-id error from the server as no membership", async () => {
    const failing = {
      auth: { getSession: () => Promise.resolve({ data: { session: { user: { id: "u1" } } } }) },
      from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ eq: () => Promise.resolve({ data: null, error: { code: "22P02" } }) }) }) }) }),
    } as unknown as Parameters<typeof getMembership>[0];
    expect(await getMembership(failing, "00000000-0000-0000-0000-000000000000")).toBeNull();
  });

  it("refuses a blank team name", async () => {
    const u = await newUser("blank");
    await expect(createTeam(u.client, "   ")).rejects.toThrow(new UserError("Enter a team name."));
    await expect(createTeam(u.client, "   ")).rejects.toBeInstanceOf(UserError);
  });

  it("sorts teams by name and counts active people", async () => {
    const u = await newUser("sort");
    const b = await createTeam(u.client, "Beta");
    await createTeam(u.client, "Alpha");
    await seedMember(b, { name: "Extra" });
    await seedMember(b, { name: "Gone", active: false });
    const list = await listMyTeams(u.client);
    expect(list.map((t) => [t.name, t.people])).toEqual([["Alpha", 1], ["Beta", 2]]);
  });

  it("drops a removed member from the list and the membership", async () => {
    const owner = await newUser("o");
    const m = await newUser("m");
    const team = await seedTeam(owner);
    await seedMember(team, { user: m, name: "Em" });
    expect(await getMembership(m.client, team)).not.toBeNull();
    await service.from("team_members").update({ active: false }).eq("team_id", team).eq("profile_id", m.id);
    expect(await getMembership(m.client, team)).toBeNull();
    expect(await listMyTeams(m.client)).toEqual([]);
  });

  it("gives null for another team", async () => {
    const a = await newUser("a");
    const c = await newUser("c");
    const other = await seedTeam(c);
    expect(await getMembership(a.client, other)).toBeNull();
  });

  it("views, accepts and declines invites", async () => {
    const admin = await newUser("adm");
    const team = await seedTeam(admin, "Invite Team");
    const guest = await newUser("guest");
    const stranger = await newUser("stranger");
    const codeA = await invite(admin, team, { name: "Guest", email: guest.email });

    expect(await viewInvite(anonClient(), codeA)).toMatchObject({
      teamId: team,
      teamName: "Invite Team",
      email: guest.email,
      isAdmin: false,
      isMember: true,
    });
    expect(await viewInvite(anonClient(), "ZZZZZZZZZZZZ")).toBeNull();

    expect(await acceptInvite(stranger.client, codeA)).toBe("wrong_email");
    expect(await acceptInvite(guest.client, codeA)).toBe("joined");
    expect((await listMyTeams(guest.client)).map((t) => t.name)).toEqual(["Invite Team"]);
    expect(await acceptInvite(guest.client, codeA)).toBe("not_found");

    const other = await newUser("decl");
    const codeB = await invite(admin, team, { name: "Decl", email: other.email });
    expect(await declineInvite(other.client, codeB)).toBe("declined");
    expect(await viewInvite(anonClient(), codeB)).toBeNull();
  });
});
