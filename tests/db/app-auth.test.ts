import { describe, expect, it } from "vitest";
import { AUTH_COPY, changePassword, signIn, signOut, signUp } from "../../src/lib/auth";
import { anonClient, rows, service, uniqueEmail } from "./helpers";

describe("auth module", () => {
  it("signs up with a session and the given name", async () => {
    const db = anonClient();
    const email = uniqueEmail("signup");
    expect(await signUp(db, "  Sari Putri ", ` ${email.toUpperCase()} `, "password-123")).toEqual({ ok: true });
    const { data } = await db.auth.getSession();
    expect(data.session).not.toBeNull();
    const [p] = await rows(service.from("profiles").select("display_name").eq("id", data.session!.user.id));
    expect(p.display_name).toBe("Sari Putri");
  });

  it("rejects a second sign-up with the same email in any case", async () => {
    const email = uniqueEmail("dupe");
    expect(await signUp(anonClient(), "Dupe", email, "password-123")).toEqual({ ok: true });
    expect(await signUp(anonClient(), "Dupe", email.toUpperCase(), "password-123")).toEqual({
      ok: false,
      message: AUTH_COPY.alreadyRegistered,
    });
  });

  it("checks the form before calling the server", async () => {
    const db = anonClient();
    expect(await signUp(db, "A", uniqueEmail("short"), "1234567")).toEqual({ ok: false, message: "Use at least 8 characters." });
    expect(await signUp(db, "  ", uniqueEmail("blank"), "password-123")).toEqual({
      ok: false,
      message: "Enter your name. It shows on your tasks.",
    });
    expect(await signUp(db, "A", "not-an-email", "password-123")).toEqual({ ok: false, message: "Enter your email address." });
    expect((await db.auth.getSession()).data.session).toBeNull();
  });

  it("gives one message for a wrong password and an unknown email", async () => {
    const email = uniqueEmail("login");
    await signUp(anonClient(), "Login", email, "password-123");
    const wrong = { ok: false, message: "Email or password is not right." };
    expect(await signIn(anonClient(), email, "wrong-password")).toEqual(wrong);
    expect(await signIn(anonClient(), uniqueEmail("nobody"), "password-123")).toEqual(wrong);
    expect(await signIn(anonClient(), ` ${email} `, "password-123")).toEqual({ ok: true });
  });

  it("changes the password only with the right current one", async () => {
    const email = uniqueEmail("change");
    const db = anonClient();
    await signUp(db, "Change", email, "password-123");
    expect(await changePassword(db, email, "not-the-one", "new-password-1")).toEqual({
      ok: false,
      message: "Your current password is not right.",
    });
    expect(await signIn(anonClient(), email, "password-123")).toEqual({ ok: true });
    expect(await changePassword(db, email, "password-123", "new-password-1")).toEqual({ ok: true });
    expect(await signIn(anonClient(), email, "new-password-1")).toEqual({ ok: true });
  });

  it("refuses a new password equal to the current one", async () => {
    const email = uniqueEmail("same");
    const db = anonClient();
    await signUp(db, "Same", email, "password-123");
    expect(await changePassword(db, email, "password-123", "password-123")).toEqual({
      ok: false,
      message: "Use a new password that is different from your current one.",
    });
  });

  it("signs out on this device when the server cannot be reached", async () => {
    const db = anonClient();
    await signUp(db, "Out", uniqueEmail("out"), "password-123");
    const real = db.auth.signOut.bind(db.auth);
    db.auth.signOut = (async (options) =>
      options?.scope === "local" ? real(options) : { error: new Error("offline") }) as typeof db.auth.signOut;
    await signOut(db);
    expect((await db.auth.getSession()).data.session).toBeNull();
  });

  it("does not report an error when the local sign-out cleared the session but could not reach the server", async () => {
    const db = anonClient();
    await signUp(db, "Gone", uniqueEmail("gone"), "password-123");
    const real = db.auth.signOut.bind(db.auth);
    // Offline, the local scope removes the session first, then returns the failed revoke request's error.
    db.auth.signOut = (async (options) => {
      if (options?.scope === "local") await real(options);
      return { error: new Error("offline") };
    }) as typeof db.auth.signOut;
    await expect(signOut(db)).resolves.toBeUndefined();
    expect((await db.auth.getSession()).data.session).toBeNull();
  });

  it("throws when even the local sign-out fails and the session remains", async () => {
    const db = anonClient();
    await signUp(db, "Stuck", uniqueEmail("stuck"), "password-123");
    db.auth.signOut = (async () => ({ error: new Error("offline") })) as typeof db.auth.signOut;
    await expect(signOut(db)).rejects.toThrow("offline");
  });
});
