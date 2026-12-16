import { describe, expect, it } from "vitest";
import { linkLabel, noteParts, uniqueLinks } from "./links";

describe("linkLabel", () => {
  const cases: [string, string][] = [
    ["https://www.notion.so/x", "Notion"],
    ["https://team.notion.site/x", "Notion"],
    ["https://app.notion.com/p/x", "Notion"],
    ["https://docs.google.com/spreadsheets/d/1", "Google Sheets"],
    ["https://docs.google.com/document/d/1", "Google Docs"],
    ["https://docs.google.com/presentation/d/1", "Google Slides"],
    ["https://docs.google.com/forms/d/1", "Google Forms"],
    ["https://docs.google.com/other", "Google Docs"],
    ["https://drive.google.com/x", "Google Drive"],
    ["https://github.com/a/b", "GitHub"],
    ["https://gitlab.com/a", "GitLab"],
    ["https://x.slack.com/a", "Slack"],
    ["https://www.figma.com/f", "Figma"],
    ["https://acme.atlassian.net/browse/X-1", "Jira"],
    ["https://www.loom.com/share/1", "Loom"],
    ["https://www.example.com/a", "example.com"],
    ["not a url", "Link"],
  ];
  it.each(cases)("labels %s as %s", (url, label) => {
    expect(linkLabel(url)).toBe(label);
  });
});

describe("noteParts", () => {
  it("splits text around a URL and stops the URL before a closing bracket", () => {
    expect(noteParts("see https://github.com/a/b) and more")).toEqual([
      { text: "see " },
      { url: "https://github.com/a/b", label: "GitHub" },
      { text: ") and more" },
    ]);
  });

  it("returns the whole text when there is no URL", () => {
    expect(noteParts("plain note")).toEqual([{ text: "plain note" }]);
  });
});

describe("uniqueLinks", () => {
  it("drops empty values and keeps the first occurrence", () => {
    expect(uniqueLinks(["https://a.example.com", null, undefined, "", "https://b.example.com", "https://a.example.com"])).toEqual([
      "https://a.example.com",
      "https://b.example.com",
    ]);
  });
});
