import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/supabase", () => ({ supabase: {} }));
vi.mock("../../lib/work", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/work")>()),
  saveInlineEdits: vi.fn(),
}));
vi.mock("../../ui/unsaved", () => ({ useUnsavedChanges: vi.fn(() => vi.fn()) }));

import { UserError } from "../../lib/errors";
import { OWN_ONLY, saveInlineEdits } from "../../lib/work";
import { ToastProvider } from "../../ui/Toast";
import { useUnsavedChanges } from "../../ui/unsaved";
import { task } from "./fixtures";
import { useInlineEdits } from "./useInlineEdits";

const TASKS = [task({ id: "a" }), task({ id: "b", environment: "Prod", actualHours: 2, status: "In Progress" })];
const onSaved = vi.fn();
const wrapper = ({ children }: { children: ReactNode }) => <ToastProvider>{children}</ToastProvider>;
const setup = () => renderHook(() => useInlineEdits(TASKS, { onSaved }), { wrapper });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(saveInlineEdits).mockResolvedValue(1);
  onSaved.mockResolvedValue(undefined);
});

describe("useInlineEdits", () => {
  it("counts changed rows and registers unsaved changes", () => {
    const { result } = setup();
    expect(result.current.count).toBe(0);
    expect(vi.mocked(useUnsavedChanges)).toHaveBeenLastCalledWith(false);
    act(() => result.current.setStatus("a", "Done"));
    act(() => result.current.setActual("b", "3", false));
    expect(result.current.count).toBe(2);
    expect([...result.current.changedIds].sort()).toEqual(["a", "b"]);
    expect(vi.mocked(useUnsavedChanges)).toHaveBeenLastCalledWith(true);
  });

  it("a value equal to the saved one is not a change; undo restores", () => {
    const { result } = setup();
    act(() => result.current.setStatus("a", "To Do"));
    expect(result.current.count).toBe(0);
    act(() => result.current.setStatus("a", "Done"));
    act(() => result.current.undo("a"));
    expect(result.current.count).toBe(0);
    expect(result.current.pending.has("a")).toBe(false);
  });

  it("Save all sends one request with only the changed columns, then reloads", async () => {
    const { result } = setup();
    act(() => result.current.setStatus("a", "Done"));
    act(() => result.current.setActual("b", "3.5", false));
    await act(() => result.current.saveAll());
    expect(saveInlineEdits).toHaveBeenCalledTimes(1);
    expect(saveInlineEdits).toHaveBeenCalledWith(expect.anything(), [
      { id: "a", status: "Done" },
      { id: "b", actualHours: 3.5 },
    ]);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(result.current.pending.size).toBe(0);
  });

  it("saveRow sends only that row", async () => {
    const { result } = setup();
    act(() => result.current.setStatus("a", "Done"));
    act(() => result.current.setStatus("b", "Blocked"));
    await act(() => result.current.saveRow("a"));
    expect(saveInlineEdits).toHaveBeenCalledWith(expect.anything(), [{ id: "a", status: "Done" }]);
    expect(result.current.changedIds.has("b")).toBe(true);
    expect(result.current.changedIds.has("a")).toBe(false);
  });

  it("an emptied actual is null", async () => {
    const { result } = setup();
    act(() => result.current.setActual("b", "", false));
    await act(() => result.current.saveAll());
    expect(saveInlineEdits).toHaveBeenCalledWith(expect.anything(), [{ id: "b", actualHours: null }]);
  });

  it("a negative or bad actual blocks the whole save and names the fields", async () => {
    const { result } = setup();
    act(() => result.current.setStatus("a", "Done"));
    act(() => result.current.setActual("b", "-1", false));
    await act(() => result.current.saveAll());
    expect(saveInlineEdits).not.toHaveBeenCalled();
    expect(result.current.error).toBe("Actual hours must be 0 or more. Fix the highlighted field, then save.");
    expect([...result.current.invalidIds]).toEqual(["b"]);

    act(() => result.current.setActual("a", "", true));
    await act(() => result.current.saveAll());
    expect(saveInlineEdits).not.toHaveBeenCalled();
    expect(result.current.error).toBe("Actual hours must be 0 or more. Fix the highlighted fields, then save.");
    expect(result.current.invalidIds.size).toBe(2);
  });

  it("keeps the edits and reloads when the save is refused", async () => {
    vi.mocked(saveInlineEdits).mockRejectedValue(new UserError(OWN_ONLY));
    const { result } = setup();
    act(() => result.current.setStatus("a", "Done"));
    await act(() => result.current.saveAll());
    expect(result.current.error).toBe(OWN_ONLY);
    expect(result.current.count).toBe(1);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(result.current.saving).toBe(false);
  });

  it("discardAll clears everything", () => {
    const { result } = setup();
    act(() => result.current.setStatus("a", "Done"));
    act(() => result.current.discardAll());
    expect(result.current.count).toBe(0);
  });

  it("ignores a second Save while one is running", async () => {
    let release: (n: number) => void = () => {};
    vi.mocked(saveInlineEdits).mockImplementation(() => new Promise((r) => { release = r; }));
    const { result } = setup();
    act(() => result.current.setStatus("a", "Done"));
    let first: Promise<void> = Promise.resolve();
    act(() => { first = result.current.saveAll(); void result.current.saveAll(); });
    expect(saveInlineEdits).toHaveBeenCalledTimes(1);
    await act(async () => { release(1); await first; });
  });

  it("keeps an edit made while a save is in flight", async () => {
    let release: (n: number) => void = () => {};
    vi.mocked(saveInlineEdits).mockImplementation(() => new Promise((r) => { release = r; }));
    const { result } = setup();
    act(() => result.current.setStatus("a", "Done"));
    let saving: Promise<void> = Promise.resolve();
    act(() => { saving = result.current.saveAll(); });
    act(() => result.current.setActual("a", "5", false));
    await act(async () => { release(1); await saving; });
    expect(saveInlineEdits).toHaveBeenCalledWith(expect.anything(), [{ id: "a", status: "Done" }]);
    expect(result.current.pending.get("a")).toEqual({ actual: "5" });
    expect(result.current.changedIds.has("a")).toBe(true);
  });

  it("an emptied field after a bad input saves null", async () => {
    const { result } = setup();
    act(() => result.current.setActual("b", "", true));
    act(() => result.current.setActual("b", "", false));
    await act(() => result.current.saveAll());
    expect(saveInlineEdits).toHaveBeenCalledWith(expect.anything(), [{ id: "b", actualHours: null }]);
  });
});
