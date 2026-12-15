import { describe, expect, it } from "vitest";
import { UserError } from "../../src/lib/errors";
import { getProfile, updateDisplayName } from "../../src/lib/profile";
import { newUser, service } from "./helpers";

describe("profile module", () => {
  it("saves a trimmed display name", async () => {
    const u = await newUser("prof", { name: "Old Name" });
    await updateDisplayName(u.client, "  New Name  ");
    expect((await getProfile(u.client)).displayName).toBe("New Name");
  });

  it("refuses a blank name", async () => {
    const u = await newUser("blankprof");
    await expect(updateDisplayName(u.client, "   ")).rejects.toBeInstanceOf(UserError);
  });

  it("throws instead of reporting success when no row was updated", async () => {
    const u = await newUser("ghost");
    // Without its profile row the update matches nothing and PostgREST reports no error.
    await service.from("profiles").delete().eq("id", u.id);
    await expect(updateDisplayName(u.client, "Someone")).rejects.toBeInstanceOf(UserError);
  });
});
