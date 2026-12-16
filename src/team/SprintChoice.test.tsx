import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/supabase", () => ({ supabase: {} }));
vi.mock("../lib/planning", () => ({ listSprints: vi.fn(), listProjects: vi.fn(), workCounts: vi.fn() }));

import { listProjects, listSprints, workCounts, type Sprint } from "../lib/planning";
import { ClosedBanner } from "../ui/ClosedBanner";
import { SprintSelect } from "../ui/SprintSelect";
import { SprintChoiceProvider, useSprintChoice } from "./SprintChoice";
import { TeamContext } from "./TeamContext";

const TEAM = { id: "t1", name: "Billing QA", people: 3, isAdmin: true, isMember: true, memberId: "m1" };
const PROFILE = { id: "u1", displayName: "Dina Test", email: "dina@example.com" };
const sp = (o: Partial<Sprint> & Pick<Sprint, "id">): Sprint => ({
  track: "qa", name: o.id, startDate: "2020-01-01", endDate: "2020-01-31", workingDays: 20, isActive: false, closed: false, capacityMonth: "2020-01-01", ...o,
});
const SPRINTS = [
  sp({ id: "s3", startDate: "2020-03-01", endDate: "2020-03-31" }),
  sp({ id: "s2", startDate: "2020-02-01", endDate: "2020-02-29", isActive: true }),
  sp({ id: "s1" }),
];

function Probe() {
  const { chosen, choose, openCounts, error, sprints, reload, refreshCounts } = useSprintChoice();
  return (
    <>
      <p data-testid="qa">{chosen("qa")?.id ?? "none"}</p>
      <p data-testid="auto">{chosen("automation")?.id ?? "none"}</p>
      <p data-testid="counts">{openCounts ? JSON.stringify(openCounts) : "null"}</p>
      <p data-testid="error">{error ?? "ok"}</p>
      <p data-testid="n">{sprints.length}</p>
      <button onClick={() => void reload()}>reload</button>
      <button onClick={() => void refreshCounts()}>refresh</button>
      <button onClick={() => choose("qa", "s1")}>pick s1</button>
    </>
  );
}

function mount(children: React.ReactNode = <Probe />, team = TEAM) {
  return render(
    <MemoryRouter>
      <TeamContext.Provider value={{ team, profile: PROFILE, reload: async () => {} }}>
        <SprintChoiceProvider>{children}</SprintChoiceProvider>
      </TeamContext.Provider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  sessionStorage.clear();
  vi.mocked(listSprints).mockReset().mockResolvedValue(SPRINTS);
  vi.mocked(listProjects).mockReset().mockResolvedValue([{ id: "p1", name: "Billing", tracks: ["qa"] }, { id: "po", name: "OffDay", tracks: ["qa"] }]);
  vi.mocked(workCounts).mockReset().mockResolvedValue([]);
});

describe("SprintChoiceProvider", () => {
  it("falls back to the active sprint, then writes and restores the choice", async () => {
    const first = mount();
    await waitFor(() => expect(screen.getByTestId("qa")).toHaveTextContent("s2"));
    expect(screen.getByTestId("auto")).toHaveTextContent("none");
    await userEvent.click(screen.getByRole("button", { name: "pick s1" }));
    expect(screen.getByTestId("qa")).toHaveTextContent("s1");
    expect(sessionStorage.getItem("qa-sprint:t1:qa")).toBe("s1");
    first.unmount();
    mount();
    await waitFor(() => expect(screen.getByTestId("qa")).toHaveTextContent("s1"));
  });

  it("ignores a stored id that no longer exists", async () => {
    sessionStorage.setItem("qa-sprint:t1:qa", "gone");
    mount();
    await waitFor(() => expect(screen.getByTestId("qa")).toHaveTextContent("s2"));
  });

  it("takes the newest sprint when none is active", async () => {
    vi.mocked(listSprints).mockResolvedValue(SPRINTS.map((s) => ({ ...s, isActive: false })));
    mount();
    await waitFor(() => expect(screen.getByTestId("qa")).toHaveTextContent("s3"));
  });

  it("counts open tasks without OffDay or Done, with no status as open, and follows the chosen sprint", async () => {
    const r = (o: object) => ({ ownerId: "m2", sprintId: "s2", projectId: "p1", track: "qa" as const, total: 9, notDone: 2, ...o });
    vi.mocked(workCounts).mockResolvedValue([
      r({}), r({ ownerId: "m1", notDone: 1 }), r({ projectId: "po", notDone: 7 }), r({ projectId: null, notDone: 3 }), r({ sprintId: "s1", notDone: 6 }),
    ]);
    mount();
    await waitFor(() => expect(screen.getByTestId("counts")).toHaveTextContent('{"qa":6,"automation":0,"mine":1}'));
    await userEvent.click(screen.getByRole("button", { name: "pick s1" }));
    expect(screen.getByTestId("counts")).toHaveTextContent('{"qa":6,"automation":0,"mine":0}');
  });

  it("exposes a failed sprint load and clears it on the next good load", async () => {
    vi.mocked(listSprints).mockRejectedValueOnce(new Error("boom"));
    mount();
    await waitFor(() => expect(screen.getByTestId("error")).not.toHaveTextContent("ok"));
    expect(screen.getByTestId("n")).toHaveTextContent("0");
    await userEvent.click(screen.getByRole("button", { name: "reload" }));
    await waitFor(() => expect(screen.getByTestId("error")).toHaveTextContent("ok"));
    expect(screen.getByTestId("n")).toHaveTextContent("3");
  });

  it("ignores an older sprint load that resolves after a newer one", async () => {
    let slow!: (v: Sprint[]) => void;
    vi.mocked(listSprints).mockReset()
      .mockReturnValueOnce(new Promise<Sprint[]>((r) => { slow = r; }))
      .mockResolvedValue(SPRINTS);
    mount();
    await userEvent.click(screen.getByRole("button", { name: "reload" }));
    await waitFor(() => expect(screen.getByTestId("n")).toHaveTextContent("3"));
    slow([]);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByTestId("n")).toHaveTextContent("3");
  });

  it("ignores an older counts load that resolves after a newer one", async () => {
    const row = { ownerId: "m2", sprintId: "s2", projectId: "p1", track: "qa" as const, total: 9 };
    let slow!: (v: unknown[]) => void;
    vi.mocked(workCounts).mockReset()
      .mockReturnValueOnce(new Promise((r) => { slow = r as typeof slow; }))
      .mockResolvedValue([{ ...row, notDone: 4 }]);
    mount();
    await waitFor(() => expect(listSprints).toHaveBeenCalled());
    await userEvent.click(screen.getByRole("button", { name: "refresh" }));
    await waitFor(() => expect(screen.getByTestId("counts")).toHaveTextContent('"qa":4'));
    slow([{ ...row, notDone: 9 }]);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByTestId("counts")).toHaveTextContent('"qa":4');
  });

  it("has no counts for a team without a sprint", async () => {
    vi.mocked(listSprints).mockResolvedValue([]);
    mount();
    await waitFor(() => expect(workCounts).toHaveBeenCalled());
    expect(screen.getByTestId("counts")).toHaveTextContent("null");
  });
});

describe("SprintSelect", () => {
  it("lists the track's sprints newest first and keeps the old value when the guard says no", async () => {
    const guard = vi.fn().mockResolvedValue(false);
    mount(<SprintSelect track="qa" label="Sprint" onBeforeChange={guard} />);
    const select = await screen.findByRole("combobox", { name: "Sprint" });
    expect(Array.from((select as HTMLSelectElement).options).map((o) => o.value)).toEqual(["s3", "s2", "s1"]);
    expect(select).toHaveValue("s2");
    await userEvent.selectOptions(select, "s1");
    expect(guard).toHaveBeenCalled();
    expect(select).toHaveValue("s2");
    guard.mockResolvedValue(true);
    await userEvent.selectOptions(select, "s1");
    await waitFor(() => expect(select).toHaveValue("s1"));
  });
});

describe("ClosedBanner", () => {
  it("says the sprint is closed and links admins to Sprints", () => {
    render(<MemoryRouter><ClosedBanner sprint={sp({ id: "s1", name: "Sprint 1", closed: true })} isAdmin teamId="t1" /></MemoryRouter>);
    expect(screen.getByRole("note")).toHaveTextContent("Sprint 1 is closed. Tasks and capacity are read only.");
    expect(screen.getByRole("link", { name: "Manage sprints" })).toHaveAttribute("href", "/t/t1/sprints");
  });

  it("hides the link from non-admins and renders nothing for an open sprint", () => {
    const { rerender } = render(<MemoryRouter><ClosedBanner sprint={sp({ id: "s1", closed: true })} isAdmin={false} teamId="t1" /></MemoryRouter>);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    rerender(<MemoryRouter><ClosedBanner sprint={sp({ id: "s1" })} isAdmin teamId="t1" /></MemoryRouter>);
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });
});
