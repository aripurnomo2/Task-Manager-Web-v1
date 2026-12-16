import { describe, expect, it } from "vitest";
import { UserError } from "../../src/lib/errors";
import {
  cancelInvite, createInvite, createLinkInvite, inviteLink, listInvites, listPeople,
  removeMember, renameTeam, setAccess,
} from "../../src/lib/people";
import { newUser, seedMember, seedTeam, service } from "./helpers";

const STALE = "This was changed by someone else, and the page now shows the latest version. Check it and try again.";

describe("people module", () => {
  it("lists active people with names, emails and isYou, sorted ignoring case", async () => {
    const a = await newUser("pa", { name: "zed" });
    const b = await newUser("pb", { name: "Bea" });
    const team = await seedTeam(a);
    await seedMember(team, { user: b, name: "stale name", admin: true });
    await seedMember(team, { name: "adam" });
    await seedMember(team, { name: "Gone", active: false });
    const list = await listPeople(a.client, team);
    expect(list.map((p) => p.name)).toEqual(["adam", "Bea", "zed"]);
    expect(list[0]).toMatchObject({ email: null, isYou: false, isAdmin: false, isMember: true });
    expect(list[1]).toMatchObject({ email: b.email, isYou: false, isAdmin: true });
    expect(list[2]).toMatchObject({ email: a.email, isYou: true });
  });

  it("renames the team and refuses a blank name", async () => {
    const a = await newUser("rn");
    const team = await seedTeam(a, "Old");
    await renameTeam(a.client, team, "  New  ");
    expect((await service.from("teams").select("name").eq("id", team).single()).data?.name).toBe("New");
    await expect(renameTeam(a.client, team, " ")).rejects.toThrow(new UserError("Enter a team name."));
  });

  it("throws the stale message when a member renames the team", async () => {
    const a = await newUser("st1");
    const b = await newUser("st2");
    const team = await seedTeam(a);
    await seedMember(team, { user: b, name: "Bo" });
    await expect(renameTeam(b.client, team, "Mine")).rejects.toThrow(new UserError(STALE));
  });

  it("sets access, removes a member and throws stale for a missing row", async () => {
    const a = await newUser("ac");
    const team = await seedTeam(a);
    const m = await seedMember(team, { name: "Cy" });
    await setAccess(a.client, m, { isAdmin: true, isMember: false });
    expect((await listPeople(a.client, team)).find((p) => p.memberId === m)).toMatchObject({ isAdmin: true, isMember: false });
    await removeMember(a.client, m);
    expect((await listPeople(a.client, team)).map((p) => p.memberId)).not.toContain(m);
    await expect(setAccess(a.client, "00000000-0000-0000-0000-000000000000", { isAdmin: true, isMember: true })).rejects.toThrow(new UserError(STALE));
    await expect(removeMember(a.client, "00000000-0000-0000-0000-000000000000")).rejects.toThrow(new UserError(STALE));
  });

  it("refuses to take Admin from the last admin with 23514, not the stale message", async () => {
    const a = await newUser("la");
    const team = await seedTeam(a);
    const me = (await listPeople(a.client, team))[0];
    const err = await setAccess(a.client, me.memberId, { isAdmin: false, isMember: true }).catch((e) => e);
    expect(err).not.toBeInstanceOf(UserError);
    expect(err.code).toBe("23514");
  });

  it("creates, lists newest first, and cancels invites", async () => {
    const a = await newUser("iv");
    const team = await seedTeam(a);
    const c1 = await createInvite(a.client, team, { name: " Eli ", email: " Eli@Example.com ", isAdmin: false, isMember: true });
    const c2 = await createInvite(a.client, team, { name: "Fay", email: "fay@example.com", isAdmin: true, isMember: false });
    const list = await listInvites(a.client, team);
    expect(list.map((i) => i.code)).toEqual([c2, c1]);
    expect(list[1]).toMatchObject({ email: "eli@example.com", name: "Eli", memberId: null, isAdmin: false, isMember: true });
    await cancelInvite(a.client, team, "ELI@example.com");
    expect((await listInvites(a.client, team)).map((i) => i.code)).toEqual([c2]);
    await expect(cancelInvite(a.client, team, "eli@example.com")).rejects.toThrow(new UserError(STALE));
  });

  it("creates a Link email invite for a member without an account", async () => {
    const a = await newUser("lk");
    const team = await seedTeam(a);
    const m = await seedMember(team, { name: "Gus" });
    const person = (await listPeople(a.client, team)).find((p) => p.memberId === m)!;
    await createLinkInvite(a.client, team, person, "gus@example.com");
    expect((await listInvites(a.client, team))[0]).toMatchObject({ name: "Gus", memberId: m, email: "gus@example.com" });
  });

  it("gives a friendly message for a duplicate invite", async () => {
    const a = await newUser("dup");
    const team = await seedTeam(a);
    const input = { name: "Hal", email: "hal@example.com", isAdmin: false, isMember: true };
    await createInvite(a.client, team, input);
    await expect(createInvite(a.client, team, { ...input, email: "HAL@example.com" })).rejects.toThrow(
      new UserError("This email already has an invite."),
    );
  });

  it("gives a member no invites", async () => {
    const a = await newUser("ni1");
    const b = await newUser("ni2");
    const team = await seedTeam(a);
    await seedMember(team, { user: b, name: "Ivy" });
    await createInvite(a.client, team, { name: "Jo", email: "jo@example.com", isAdmin: false, isMember: true });
    expect(await listInvites(b.client, team)).toEqual([]);
  });

  it("builds the invite link", () => {
    expect(inviteLink("ABC", "https://x.example.com")).toBe("https://x.example.com/join/ABC");
  });
});
