import { beforeAll, expect, test } from "vitest";
import { code, newUser, rows, seedMember, seedTeam, service, type TestUser } from "./helpers";

let a: TestUser, b: TestUser, team: string;
const sprint = (o: object) => ({ team_id: team, track: "qa", name: "Sprint7", start_date: "2026-12-01", end_date: "2026-12-31", default_working_days: 23, ...o });
const month = async (s: string, e: string) => (await a.client.rpc("sprint_capacity_month", { p_start: s, p_end: e })).data;
beforeAll(async () => {
  a = await newUser("dina"); b = await newUser("raka");
  team = await seedTeam(a, "Team One"); await seedMember(team, { user: b, name: "raka" });
});

test("a new team starts with its default projects and sprint lengths", async () => {
  expect(await rows(a.client.from("projects").select("name,tracks,active").eq("team_id", team).order("name"))).toEqual([
    { name: "Automation Test", tracks: ["automation"], active: true },
    { name: "General", tracks: ["qa"], active: true },
    { name: "OffDay", tracks: ["qa", "automation"], active: true },
  ]);
  expect(await rows(a.client.from("team_sprint_settings").select("track,length_count,length_unit").eq("team_id", team).order("track"))).toEqual([
    { track: "qa", length_count: 1, length_unit: "months" },
    { track: "automation", length_count: 1, length_unit: "weeks" },
  ]);
});

test("a sprint counts toward the month holding most of its working days, the later month on a tie", async () => {
  expect(await month("2026-12-01", "2026-12-31")).toBe("2026-12-01");
  expect(await month("2025-12-29", "2026-01-02")).toBe("2025-12-01"); // 3 days in December, 2 in January
  expect(await month("2026-12-30", "2027-01-04")).toBe("2027-01-01"); // 2 and 2
});

test("only an admin manages sprints, projects and sprint length", async () => {
  expect(await code(b.client.from("sprints").insert(sprint({ name: "B1" })))).toBe("42501");
  expect(await code(b.client.from("projects").insert({ team_id: team, name: "Billing Portal", tracks: ["qa"] }))).toBe("42501");
  expect(await rows(b.client.from("team_sprint_settings").update({ length_count: 2 }).eq("team_id", team).select())).toEqual([]);
  expect(await code(a.client.from("projects").insert({ team_id: team, name: "Billing Portal", tracks: ["qa"], ticket_prefixes: ["BILL", "BUG"] }))).toBeNull();
  expect((await rows(b.client.from("projects").select("name").eq("team_id", team))).length).toBe(4);
});

test("the first sprint of each type becomes active on its own, later ones do not", async () => {
  const s7 = (await rows(a.client.from("sprints").insert(sprint({})).select("id,is_active,capacity_month")))[0];
  expect(s7).toMatchObject({ is_active: true, capacity_month: "2026-12-01" });
  const s8 = (await rows(a.client.from("sprints").insert(sprint({ name: "Sprint8", start_date: "2027-01-01", end_date: "2027-01-31" })).select("is_active")))[0];
  expect(s8.is_active).toBe(false);
  const auto = (await rows(a.client.from("sprints").insert(sprint({ track: "automation" })).select("is_active")))[0];
  expect(auto.is_active).toBe(true); // same name, other type
  expect(await code(a.client.from("sprints").insert(sprint({})))).toBe("23505");
});

test("set_active_sprint moves the active sprint and closes nothing", async () => {
  const list = await rows(a.client.from("sprints").select("id,name").eq("team_id", team).eq("track", "qa").order("name"));
  expect(await code(b.client.rpc("set_active_sprint", { p_sprint: list[1].id }))).toBe("42501");
  expect(await code(a.client.rpc("set_active_sprint", { p_sprint: list[1].id }))).toBeNull();
  expect(await rows(a.client.from("sprints").select("name,is_active,closed_at").eq("team_id", team).eq("track", "qa").order("name")))
    .toEqual([{ name: "Sprint7", is_active: false, closed_at: null }, { name: "Sprint8", is_active: true, closed_at: null }]);
  expect(await code(a.client.from("sprints").update({ is_active: true }).eq("id", list[0].id))).toBe("42501");
});

test("only an inactive sprint is deleted", async () => {
  const list = await rows(a.client.from("sprints").select("id,name").eq("team_id", team).eq("track", "qa").order("name"));
  expect(await rows(a.client.from("sprints").delete().eq("id", list[1].id).select())).toEqual([]);
  expect((await rows(a.client.from("sprints").delete().eq("id", list[0].id).select())).length).toBe(1);
});

test("data rules for sprints, sprint length and projects", async () => {
  expect(await code(a.client.from("sprints").insert(sprint({ name: "Bad", start_date: "2027-02-10", end_date: "2027-02-01" })))).toBe("23514");
  const len = (n: number, u: string) => code(a.client.from("team_sprint_settings").update({ length_count: n, length_unit: u }).eq("team_id", team).eq("track", "qa"));
  expect(await len(60, "days")).toBeNull();
  expect(await len(61, "days")).toBe("23514");
  expect(await len(27, "weeks")).toBe("23514");
  expect(await len(0, "months")).toBe("23514");
  expect(await code(a.client.from("projects").insert({ team_id: team, name: "general", tracks: ["qa"] }))).toBe("23505");
  expect(await code(a.client.from("projects").insert({ team_id: team, name: "Empty", tracks: [] }))).toBe("23514");
});

test("an admin without member access manages sprints, projects and sprint length", async () => {
  const d = await newUser("dewi");
  await seedMember(team, { user: d, name: "dewi", admin: true, member: false });
  const s = (await rows(d.client.from("sprints").insert(sprint({ name: "D1", start_date: "2027-03-01", end_date: "2027-03-31" })).select("id")))[0].id;
  expect((await rows(d.client.from("sprints").update({ name: "D1b" }).eq("id", s).select())).length).toBe(1);
  const p = (await rows(d.client.from("projects").insert({ team_id: team, name: "Reports", tracks: ["qa"] }).select("id")))[0].id;
  expect((await rows(d.client.from("projects").update({ active: false }).eq("id", p).select())).length).toBe(1);
  expect((await rows(d.client.from("team_sprint_settings").update({ length_count: 2 }).eq("team_id", team).eq("track", "automation").select())).length).toBe(1);
});

test("a member who is not an admin cannot update or delete sprints and projects, or add sprint length", async () => {
  const s = (await rows(a.client.from("sprints").insert(sprint({ name: "Guarded", start_date: "2027-04-01", end_date: "2027-04-30" })).select("id")))[0].id;
  const p = (await rows(a.client.from("projects").insert({ team_id: team, name: "Guarded", tracks: ["qa"] }).select("id")))[0].id;
  expect(await rows(b.client.from("sprints").update({ name: "Hacked" }).eq("id", s).select())).toEqual([]);
  expect(await rows(b.client.from("sprints").delete().eq("id", s).select())).toEqual([]);
  expect(await rows(b.client.from("projects").update({ name: "Hacked" }).eq("id", p).select())).toEqual([]);
  expect(await rows(b.client.from("projects").delete().eq("id", p).select())).toEqual([]);
  expect(await code(b.client.from("team_sprint_settings").insert({ team_id: team, track: "qa", length_count: 1, length_unit: "weeks" }))).toBe("42501");
  expect((await rows(service.from("sprints").select("name").eq("id", s)))[0].name).toBe("Guarded");
  expect((await rows(service.from("projects").select("name").eq("id", p)))[0].name).toBe("Guarded");
});

test("hours in a sprint's default working days are finite and not negative", async () => {
  expect(await code(a.client.from("sprints").insert(sprint({ name: "Nan", start_date: "2027-05-01", end_date: "2027-05-31", default_working_days: "NaN" })))).toBe("23514");
  expect(await code(a.client.from("sprints").insert(sprint({ name: "Neg", start_date: "2027-05-01", end_date: "2027-05-31", default_working_days: -5 })))).toBe("23514");
});

test("the OffDay project cannot be renamed away, and no project can take its name", async () => {
  const list = await rows(a.client.from("projects").select("id,name").eq("team_id", team));
  const id = (n: string) => list.find((p) => p.name === n).id as string;
  expect(await code(a.client.from("projects").update({ name: "Off Day" }).eq("id", id("OffDay")))).toBe("23514");
  expect(await code(a.client.from("projects").update({ name: "OffDay" }).eq("id", id("General")))).toBe("23514");
  expect(await code(a.client.from("projects").update({ name: "offday" }).eq("id", id("General")))).toBe("23514");
  expect(await code(a.client.from("projects").update({ name: "offDAY", active: true }).eq("id", id("OffDay")))).toBe("23514");
  expect(await code(a.client.from("projects").insert({ team_id: team, name: "OFFDAY", tracks: ["qa"] }))).toBe("23505");
  expect(await code(a.client.from("projects").update({ name: "General Work" }).eq("id", id("General")))).toBeNull();
  expect(await code(a.client.from("projects").update({ active: true }).eq("id", id("OffDay")))).toBeNull();
});
