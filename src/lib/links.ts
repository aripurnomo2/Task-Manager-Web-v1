// Link chips: a short label for a URL and the splitting of note text into text and links.
// Pure, so the chips and the note rendering are unit tested without React.

const SERVICES: { domains: string[]; label: string }[] = [
  { domains: ["notion.so", "notion.site", "notion.com"], label: "Notion" },
  { domains: ["gitlab.com"], label: "GitLab" },
  { domains: ["slack.com"], label: "Slack" },
  { domains: ["figma.com"], label: "Figma" },
  { domains: ["atlassian.net"], label: "Jira" },
  { domains: ["loom.com"], label: "Loom" },
];

/** A host matches a domain when it is that domain or one of its subdomains. */
function inDomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

function googleLabel(path: string): string {
  if (path.startsWith("/spreadsheets/")) return "Google Sheets";
  if (path.startsWith("/presentation/")) return "Google Slides";
  if (path.startsWith("/forms/")) return "Google Forms";
  return "Google Docs";
}

export function linkLabel(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return "Link";
  }
  const host = parsed.hostname.replace(/^www\./, "");
  if (host === "docs.google.com") return googleLabel(parsed.pathname);
  if (host === "drive.google.com") return "Google Drive";
  if (host === "github.com") return "GitHub";
  for (const { domains, label } of SERVICES) {
    if (domains.some((d) => inDomain(host, d))) return label;
  }
  return host;
}

export type NotePart = { text: string } | { url: string; label: string };

// Stops before a closing bracket, and never ends on sentence punctuation: "see https://x.example.com/1." links without the dot.
const URL_PATTERN = /https?:\/\/[^\s<>"')]*[^\s<>"').,;:!?]/g;

export function noteParts(text: string): NotePart[] {
  const parts: NotePart[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const index = match.index ?? 0;
    if (index > last) parts.push({ text: text.slice(last, index) });
    parts.push({ url: match[0], label: linkLabel(match[0]) });
    last = index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

export function uniqueLinks(urls: Array<string | null | undefined>): string[] {
  return [...new Set(urls.filter((u): u is string => Boolean(u)))];
}
