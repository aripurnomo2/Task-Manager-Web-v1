import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { UserError } from "./errors";
import { addProject, makeActive, removeProjectFromTrack, type Project } from "./planning";

type Result = { data: unknown; error: unknown };

/** A chainable stand-in for a Supabase query builder: it records every call and resolves at .select(). */
function fakeDb(result: Result, rpcResult: Result = { data: null, error: null }) {
  const calls: [string, unknown[]][] = [];
  const builder: Record<string, unknown> = {};
  for (const name of ["update", "delete", "eq", "contains", "containedBy", "insert"]) {
    builder[name] = (...args: unknown[]) => {
      calls.push([name, args]);
      return builder;
    };
  }
  builder.select = (...args: unknown[]) => {
    calls.push(["select", args]);
    return Promise.resolve(result);
  };
  const db = {
    from: () => builder,
    rpc: () => Promise.resolve(rpcResult),
  } as unknown as SupabaseClient;
  return { db, calls };
}

const shared: Project = { id: "p1", name: "Alpha", tracks: ["qa", "automation"] };
const single: Project = { id: "p2", name: "Beta", tracks: ["qa"] };

describe("removeProjectFromTrack", () => {
  it("filters the update on the tracks it saw, so a changed row matches nothing", async () => {
    const { db, calls } = fakeDb({ data: [{ id: "p1" }], error: null });
    await removeProjectFromTrack(db, shared, "qa");
    expect(calls).toContainEqual(["contains", ["tracks", ["qa", "automation"]]]);
    expect(calls).toContainEqual(["containedBy", ["tracks", ["qa", "automation"]]]);
  });

  it("filters the delete on the tracks it saw", async () => {
    const { db, calls } = fakeDb({ data: [{ id: "p2" }], error: null });
    await removeProjectFromTrack(db, single, "qa");
    expect(calls.map((c) => c[0])).toContain("delete");
    expect(calls).toContainEqual(["contains", ["tracks", ["qa"]]]);
    expect(calls).toContainEqual(["containedBy", ["tracks", ["qa"]]]);
  });

  it.each([["update", shared], ["delete", single]])("reports a stale list when the %s matches no row", async (_n, project) => {
    const { db } = fakeDb({ data: [], error: null });
    await expect(removeProjectFromTrack(db, project, "qa")).rejects.toBeInstanceOf(UserError);
  });
});

describe("addProject", () => {
  it("reports a stale list when the tracks changed since the project was read", async () => {
    const listing = { data: [{ id: "p1", name: "Alpha", tracks: ["qa"] }], error: null };
    const calls: [string, unknown[]][] = [];
    const builder: Record<string, unknown> = {};
    for (const name of ["update", "eq", "contains", "containedBy"]) {
      builder[name] = (...args: unknown[]) => {
        calls.push([name, args]);
        return builder;
      };
    }
    builder.select = (...args: unknown[]) => {
      calls.push(["select", args]);
      // After update(), select() ends the write and returns no row; before it, it starts the listing.
      return calls.some((c) => c[0] === "update") ? Promise.resolve({ data: [], error: null }) : { eq: () => Promise.resolve(listing) };
    };
    const db = { from: () => builder } as unknown as SupabaseClient;
    await expect(addProject(db, "t1", "alpha", "automation")).rejects.toBeInstanceOf(UserError);
    expect(calls).toContainEqual(["contains", ["tracks", ["qa"]]]);
    expect(calls).toContainEqual(["containedBy", ["tracks", ["qa"]]]);
  });
});

describe("makeActive", () => {
  it("reports a stale list when the database refuses a sprint that was deleted elsewhere", async () => {
    const { db } = fakeDb({ data: null, error: null }, { data: null, error: { code: "42501", message: "denied" } });
    await expect(makeActive(db, "s1")).rejects.toBeInstanceOf(UserError);
  });

  it("passes other errors through", async () => {
    const boom = { code: "XX000", message: "boom" };
    const { db } = fakeDb({ data: null, error: null }, { data: null, error: boom });
    await expect(makeActive(db, "s1")).rejects.toBe(boom);
  });
});
