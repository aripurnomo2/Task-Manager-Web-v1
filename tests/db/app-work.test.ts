import { describe, expect, it } from "vitest";
import {
  OWN_ONLY, deleteTask, getTicket, listOwners, listProjectDetails, listTasks, saveInlineEdits, saveTask, ticketPrefill,
  type TaskInput,
} from "../../src/lib/work";
import { draft, seedEntry, seedMember, seedProject, seedTicket, service, world } from "./helpers";

function input(w: Awaited<ReturnType<typeof world>>, over: Partial<TaskInput> = {}): TaskInput {
  return {
    ticketCode: "BILL-2145", title: null, url: null, sprintId: w.sprint, track: "qa", projectId: w.general,
    environment: "Dev", priority: "Medium", status: "To Do", startDate: null, endDate: null,
    estHours: null, actualHours: null, links: [], notes: null, ...over,
  };
}

describe("work module", () => {
  it("listTasks returns the sprint's tasks with ticket and project names, newest first", async () => {
    const w = await world();
    const first = await seedEntry(draft(w, { created_at: "2026-12-01T10:00:00Z", est_hours: 2.5, links: ["https://example.com/a"], notes: "n" }));
    const second = await seedEntry(draft(w, { created_at: "2026-12-02T10:00:00Z", project_id: w.offDay, ticket_id: null, owner_id: w.mB }));
    await seedEntry(draft(w, { sprint_id: w.autoSprint, track: "automation", project_id: w.autoTest }));
    const list = await listTasks(w.a.client, w.team, { sprintIds: [w.sprint] });
    expect(list.map((t) => t.id)).toEqual([second, first]);
    expect(list[1]).toMatchObject({
      ticketCode: "BILL-2145", ticketTitle: "BILL-2145", projectName: "General", isOffDay: false, ownerId: w.mA,
      track: "qa", environment: "Dev", status: "To Do", priority: "Medium", estHours: 2.5, links: ["https://example.com/a"], notes: "n",
    });
    expect(list[0]).toMatchObject({ ticketId: null, ticketCode: null, projectName: "OffDay", isOffDay: true });
    const mine = await listTasks(w.a.client, w.team, { sprintIds: [w.sprint], ownerId: w.mB });
    expect(mine.map((t) => t.id)).toEqual([second]);
    expect(await listTasks(w.a.client, w.team, { sprintIds: [w.sprint, w.autoSprint], track: "automation" })).toHaveLength(1);
    expect(await listTasks(w.a.client, w.team, { sprintIds: [] })).toEqual([]);
  });

  it("listTasks pages past 1000 rows", async () => {
    const w = await world();
    const rowsToAdd = Array.from({ length: 1005 }, () => draft(w));
    const { error } = await service.from("work_entries").insert(rowsToAdd);
    expect(error).toBeNull();
    expect(await listTasks(w.a.client, w.team, { sprintIds: [w.sprint] })).toHaveLength(1005);
  }, 60_000);

  it("listOwners includes a removed member with their name", async () => {
    const w = await world();
    await seedMember(w.team, { name: "Gone Person", active: false });
    const owners = await listOwners(w.a.client, w.team);
    expect(owners.find((o) => o.name === "Gone Person")).toMatchObject({ active: false, isYou: false, isMember: true });
    expect(owners.find((o) => o.memberId === w.mA)).toMatchObject({ isYou: true, active: true });
    expect(owners.find((o) => o.memberId === w.mB)?.name).toBeTruthy();
    const names = owners.map((o) => o.name.toLowerCase());
    expect(names).toEqual([...names].sort((x, y) => x.localeCompare(y)));
  });

  it("listProjectDetails returns prefixes and active", async () => {
    const w = await world();
    const p = await seedProject(w.team, { name: "Zeta", tracks: ["qa", "automation"], active: false });
    await service.from("projects").update({ ticket_prefixes: ["ZET"] }).eq("id", p);
    const list = await listProjectDetails(w.a.client, w.team);
    expect(list.find((x) => x.id === p)).toEqual({ id: p, name: "Zeta", tracks: ["qa", "automation"], prefixes: ["ZET"], active: false });
    expect(list.find((x) => x.name === "General")?.active).toBe(true);
  });

  it('getTicket finds "bill-2145" for ticket BILL-2145 and returns every task on it', async () => {
    const w = await world();
    await seedEntry(draft(w));
    await seedEntry(draft(w, { sprint_id: w.closedSprint, owner_id: w.mB }));
    const t = await getTicket(w.a.client, w.team, "bill-2145");
    expect(t).toMatchObject({ id: w.ticket, code: "BILL-2145" });
    expect(t?.tasks).toHaveLength(2);
    expect(await getTicket(w.a.client, w.team, "NOPE-1")).toBeNull();
    expect(await getTicket(w.a.client, w.team, "%")).toBeNull();
    expect(await getTicket(w.a.client, w.team, "BILL_2145")).toBeNull();
    expect(await getTicket(w.a.client, w.team, "BILL-2145%")).toBeNull();
  });

  it("ticketPrefill takes track and project from the newest task, not an off day", async () => {
    const w = await world();
    await seedEntry(draft(w, { created_at: "2026-12-01T10:00:00Z" }));
    await seedEntry(draft(w, { created_at: "2026-12-02T10:00:00Z", sprint_id: w.autoSprint, track: "automation", project_id: w.autoTest }));
    await seedEntry(draft(w, { created_at: "2026-12-03T10:00:00Z", project_id: w.offDay, ticket_id: null }));
    await service.from("tickets").update({ title: "Pay bill", url: "https://example.com/b" }).eq("id", w.ticket);
    expect(await ticketPrefill(w.a.client, w.team, "bill-2145")).toEqual({
      code: "BILL-2145", title: "Pay bill", url: "https://example.com/b", track: "automation", projectId: w.autoTest, taskCount: 2,
    });
    const lone = await seedTicket(w.team, w.mA, "ONLY-1");
    expect(await ticketPrefill(w.a.client, w.team, "ONLY-1")).toMatchObject({ code: "ONLY-1", track: null, projectId: null, taskCount: 0 });
    expect(lone).toBeTruthy();
    expect(await ticketPrefill(w.a.client, w.team, "NOPE-9")).toBeNull();
  });

  it("saveTask adds and edits; B saving A's task gives the own-only message", async () => {
    const w = await world();
    const id = await saveTask(w.a.client, w.team, null, input(w, { title: "Check", estHours: 3, links: ["https://example.com/x"] }));
    let [t] = await listTasks(w.a.client, w.team, { sprintIds: [w.sprint], ownerId: w.mA });
    expect(t).toMatchObject({ id, ticketCode: "BILL-2145", estHours: 3, status: "To Do" });
    await saveTask(w.a.client, w.team, id, input(w, { status: "Done", actualHours: 2 }));
    [t] = await listTasks(w.a.client, w.team, { sprintIds: [w.sprint], ownerId: w.mA });
    expect(t).toMatchObject({ id, status: "Done", actualHours: 2 });
    await expect(saveTask(w.b.client, w.team, id, input(w))).rejects.toThrow(OWN_ONLY);
  });

  it("deleteTask removes own task; deleting in a closed sprint gives the own-only message", async () => {
    const w = await world();
    const mine = await seedEntry(draft(w));
    await deleteTask(w.a.client, mine);
    expect(await listTasks(w.a.client, w.team, { sprintIds: [w.sprint] })).toEqual([]);
    const closed = await seedEntry(draft(w, { sprint_id: w.closedSprint }));
    await expect(deleteTask(w.a.client, closed)).rejects.toThrow(OWN_ONLY);
    const theirs = await seedEntry(draft(w, { owner_id: w.mB }));
    await expect(deleteTask(w.a.client, theirs)).rejects.toThrow(OWN_ONLY);
  });

  it("saveInlineEdits saves all or none", async () => {
    const w = await world();
    const mine = await seedEntry(draft(w));
    const theirs = await seedEntry(draft(w, { owner_id: w.mB }));
    await expect(
      saveInlineEdits(w.a.client, [{ id: mine, status: "Done", actualHours: 4 }, { id: theirs, status: "Done" }]),
    ).rejects.toThrow(OWN_ONLY);
    let [t] = await listTasks(w.a.client, w.team, { sprintIds: [w.sprint], ownerId: w.mA });
    expect(t).toMatchObject({ status: "To Do", actualHours: null });
    expect(await saveInlineEdits(w.a.client, [{ id: mine, status: "Done", actualHours: 4 }])).toBe(1);
    expect(await saveInlineEdits(w.a.client, [{ id: mine, actualHours: null }])).toBe(1);
    [t] = await listTasks(w.a.client, w.team, { sprintIds: [w.sprint], ownerId: w.mA });
    expect(t).toMatchObject({ status: "Done", actualHours: null });
    expect(await saveInlineEdits(w.a.client, [])).toBe(0);
  });
});
