import { describe, expect, it } from "vitest";
import { UserError, friendlyError } from "./errors";

describe("friendlyError", () => {
  it("maps 42501", () => {
    expect(friendlyError({ code: "42501", message: "permission denied for table x" })).toBe(
      "You do not have access to do this.",
    );
  });
  it("passes the readable 23514 message", () => {
    expect(friendlyError({ code: "23514", message: "A team needs at least one admin." })).toBe(
      "A team needs at least one admin.",
    );
  });
  it("maps 23505", () => {
    expect(friendlyError({ code: "23505", message: "duplicate key value" })).toBe("This already exists.");
  });
  it("maps 23503", () => {
    expect(friendlyError({ code: "23503", message: "violates foreign key constraint" })).toBe(
      "This is still in use, so it cannot be removed.",
    );
  });
  it("maps a fetch TypeError", () => {
    expect(friendlyError(new TypeError("fetch failed"))).toBe(
      "Could not reach the server. Check your connection and try again.",
    );
  });
  it("maps a Supabase retryable fetch error", () => {
    expect(friendlyError({ name: "AuthRetryableFetchError", message: "Failed to fetch" })).toBe(
      "Could not reach the server. Check your connection and try again.",
    );
  });
  it("hides anything else", () => {
    expect(friendlyError({ code: "XX000", message: "relation \"x\" does not exist" })).toBe(
      "Something went wrong. Try again.",
    );
    expect(friendlyError(undefined)).toBe("Something went wrong. Try again.");
  });
  it("returns a UserError message as is", () => {
    expect(friendlyError(new UserError("Enter a team name."))).toBe("Enter a team name.");
  });
});
