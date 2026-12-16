import { describe, expect, it } from "vitest";
import { UserError, friendlyError } from "../../src/lib/errors";
import {
  addProject, closeSprint, createSprint, deleteSprint, getSprintLengths, listProjects, listSprints,
  makeActive, removeProjectFromTrack, reopenSprint, saveSprintLength, updateSprint, workCounts,
} from "../../src/lib/planning";
import { draft, newUser, seedEntry, seedProject, seedSprint, seedTeam, seedTicket, service, world } from "./helpers";

const STALE = "This was changed by someone else, and the page now shows the latest version. Check it and try again.";

async function team() {
  const a = await newUser("pl");
  return { a, id: await seedTeam(a) };
}

describe("planning module", () => {
  it("creates, lists (newest first), updates, closes, reopens and deletes sprints", async () => {
    const { a, id } = await team();
    const s1 = await createSprint(a.client, id, "qa", { name: " S1 ", startDate: "2026-11-01", endDate: "2026-11-30", workingDays: 21 });
    const s2 = await createSprint(a.client, id, "qa", { name: "S2", startDate: "2026-12-01", endDate: "2026-12-31", workingDays: 22.5 });
    let list = await listSprints(a.client, id);
    expect(list.map((s) => s.id)).toEqual([s2, s1]);
    expect(list[1]).toMatchObject({ name: "S1", track: "qa", workingDays: 21, closed: false, capacityMonth: "2026-11-01" });
    expect(list[0].workingDays).toBe(22.5);
    await updateSprint(a.client, s2, { name: "S2b", startDate: "2026-12-02", endDate: "2026-12-30", workingDays: 20 });
    await closeSprint(a.client, s2);
    list = await listSprints(a.client, id);
    expect(list[0]).toMatchObject({ name: "S2b", startDate: "2026-12-02", workingDays: 20, closed: true });
    await reopenSprint(a.client, s2);
    expect((await listSprints(a.client, id))[0].closed).toBe(false);
    await makeActive(a.client, s2);
    await deleteSprint(a.client, s1);
    expect((await listSprints(a.client, id)).map((s) => s.id)).toEqual([s2]);
  });

  it("makes a sprint active through the RPC", async () => {
    const { a, id } = await team();
    const s1 = await seedSprint(id, { name: "A", start: "2026-11-01", end: "2026-11-30", active: true });
    const s2 = await seedSprint(id, { name: "B", start: "2026-12-01", end: "2026-12-31" });
    await makeActive(a.client, s2);
    const list = await listSprints(a.client, id);
    expect(list.find((s) => s.id === s1)?.isActive).toBe(false);
    expect(list.find((s) => s.id === s2)?.isActive).toBe(true);
  });

  it("throws the stale message when a sprint change matches nothing", async () => {
    const { a } = await team();
    const gone = "00000000-0000-0000-0000-000000000000";
    const input = { name: "X", startDate: "2026-12-01", endDate: "2026-12-31", workingDays: 20 };
    const calls = [
      () => updateSprint(a.client, gone, input),
      () => closeSprint(a.client, gone),
      () => reopenSprint(a.client, gone),
      () => deleteSprint(a.client, gone),
    ];
    for (const call of calls) await expect(call()).rejects.toThrow(new UserError(STALE));
  });

  it("starts with the seeded lengths, then saves and updates a length", async () => {
    const { a, id } = await team();
    expect(await getSprintLengths(a.client, id)).toEqual({
      qa: { count: 1, unit: "months" },
      automation: { count: 1, unit: "weeks" },
    });
    await saveSprintLength(a.client, id, "qa", { count: 2, unit: "weeks" });
    await saveSprintLength(a.client, id, "qa", { count: 3, unit: "weeks" });
    const lengths = await getSprintLengths(a.client, id);
    expect(lengths.qa).toEqual({ count: 3, unit: "weeks" });
    expect(lengths.automation).toEqual({ count: 1, unit: "weeks" });
  });

  it("falls back to the defaults and inserts when a length row is missing", async () => {
    const { a, id } = await team();
    await service.from("team_sprint_settings").delete().eq("team_id", id);
    expect(await getSprintLengths(a.client, id)).toEqual({
      qa: { count: 1, unit: "months" },
      automation: { count: 1, unit: "weeks" },
    });
    await saveSprintLength(a.client, id, "automation", { count: 2, unit: "weeks" });
    expect((await getSprintLengths(a.client, id)).automation).toEqual({ count: 2, unit: "weeks" });
  });

  it("lists projects sorted ignoring case", async () => {
    const { a, id } = await team();
    await seedProject(id, { name: "zeta" });
    await seedProject(id, { name: "Alpha", tracks: ["qa", "automation"] });
    const list = await listProjects(a.client, id);
    expect(list.map((p) => p.name)).toEqual(["Alpha", "Automation Test", "General", "OffDay", "zeta"]);
  });

  it("adds a project, adds a track to an existing name in another case, and refuses a repeat", async () => {
    const { a, id } = await team();
    await addProject(a.client, id, "  Billing  ", "qa");
    expect((await listProjects(a.client, id)).find((p) => p.name === "Billing")?.tracks).toEqual(["qa"]);
    await addProject(a.client, id, "BILLING", "automation");
    const billing = (await listProjects(a.client, id)).filter((p) => p.name.toLowerCase() === "billing");
    expect(billing).toHaveLength(1);
    expect([...billing[0].tracks].sort()).toEqual(["automation", "qa"]);
    await expect(addProject(a.client, id, "billing", "qa")).rejects.toThrow(new UserError("This project already exists for QA tasks."));
    await expect(addProject(a.client, id, "billing", "automation")).rejects.toThrow(new UserError("This project already exists for Automation."));
  });

  it("removes a track from a two-track project and deletes a one-track project", async () => {
    const { a, id } = await team();
    await seedProject(id, { name: "Both", tracks: ["qa", "automation"] });
    await seedProject(id, { name: "Solo", tracks: ["qa"] });
    let list = await listProjects(a.client, id);
    await removeProjectFromTrack(a.client, list.find((p) => p.name === "Both")!, "qa");
    list = await listProjects(a.client, id);
    expect(list.find((p) => p.name === "Both")?.tracks).toEqual(["automation"]);
    const solo = list.find((p) => p.name === "Solo")!;
    await removeProjectFromTrack(a.client, solo, "qa");
    expect((await listProjects(a.client, id)).some((p) => p.name === "Solo")).toBe(false);
    await expect(removeProjectFromTrack(a.client, solo, "qa")).rejects.toThrow(new UserError(STALE));
  });

  it("maps deleting a sprint that has a task to the in use message", async () => {
    const w = await world();
    const used = await seedSprint(w.team, { name: "Sprint9", start: "2027-01-01", end: "2027-01-31" });
    await seedEntry(draft(w, { sprint_id: used }));
    const err = await deleteSprint(w.a.client, used).catch((e) => e);
    expect(err.code).toBe("23503");
    expect(friendlyError(err)).toBe("This is still in use, so it cannot be removed.");
  });

  it("counts tasks per owner, sprint, project and track as numbers", async () => {
    const w = await world();
    const t2 = await seedTicket(w.team, w.mA, "BILL-2146");
    await seedEntry(draft(w));
    await seedEntry(draft(w, { status: "Done" }));
    await seedEntry(draft(w, { ticket_id: t2, project_id: w.general, sprint_id: w.closedSprint, status: "In Progress" }));
    const counts = await workCounts(w.a.client, w.team);
    const general = counts.find((c) => c.sprintId === w.sprint);
    expect(general).toEqual({ ownerId: w.mA, sprintId: w.sprint, projectId: w.general, track: "qa", total: 2, notDone: 1 });
    expect(counts.find((c) => c.sprintId === w.closedSprint)).toMatchObject({ total: 1, notDone: 1 });
    expect(await workCounts(w.c.client, w.team)).toEqual([]);
  });

  it("workCounts pages past 1000 groups", async () => {
    const w = await world();
    // One task in each of 1005 projects: 1005 groups, more than one API page.
    const made = await service
      .from("projects")
      .insert(Array.from({ length: 1005 }, (_, i) => ({ team_id: w.team, name: `Paging ${String(i).padStart(4, "0")}`, tracks: ["qa"] })))
      .select("id");
    expect(made.error).toBeNull();
    const ids = (made.data ?? []).map((p) => p.id as string);
    const { error } = await service.from("work_entries").insert(ids.map((project_id) => draft(w, { project_id })));
    expect(error).toBeNull();
    const counts = await workCounts(w.a.client, w.team);
    expect(counts).toHaveLength(1005);
    expect(new Set(counts.map((c) => c.projectId))).toEqual(new Set(ids));
    expect(counts.every((c) => c.total === 1 && c.notDone === 1)).toBe(true);
  }, 60_000);
});
