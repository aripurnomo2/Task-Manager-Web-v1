import { describe, expect, it } from "vitest";
import { parseInviteCode } from "./teams";

describe("parseInviteCode", () => {
  it.each([
    "AB12CD34EF56",
    "ab12-cd34-ef56",
    " AB12 CD34 EF56 ",
    "https://qa.example.com/join/AB12CD34EF56",
    "http://127.0.0.1:5173/join/ab12cd34ef56/",
  ])("reads %j", (input) => {
    expect(parseInviteCode(input)).toBe("AB12CD34EF56");
  });

  it.each(["", "hello", "AB12CD34EF5", "https://qa.example.com/teams"])("rejects %j", (input) => {
    expect(parseInviteCode(input)).toBeNull();
  });
});
