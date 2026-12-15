import { expect, test } from "vitest";
import { anonClient, uniqueEmail } from "./helpers";

test("sign up gives a session at once, without email confirmation", async () => {
  const { data, error } = await anonClient().auth.signUp({ email: uniqueEmail("signup"), password: "password-123" });
  expect(error).toBeNull();
  expect(data.session).not.toBeNull();
});

test("a password shorter than 8 characters is rejected", async () => {
  const { error } = await anonClient().auth.signUp({ email: uniqueEmail("short"), password: "1234567" });
  expect(error).not.toBeNull();
});
