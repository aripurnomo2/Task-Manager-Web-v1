import type { ReactNode } from "react";
import { Link } from "react-router";
import { useDocumentTitle } from "../ui/useDocumentTitle";
import { Wordmark } from "../ui/Wordmark";
import type { InviteView } from "../auth/useInvite";
import { inviteMessage } from "../lib/teams";

export function InviteNotice({ view, signup }: { view: InviteView; signup: boolean }) {
  if (view.state === "gone") return <p className="auth-note" role="status">{inviteMessage("not_found")}</p>;
  if (view.state !== "found") return null;
  return (
    <p className="auth-note" role="status">
      You are invited to join <b>{view.info.teamName}</b>. {signup ? "Create an account" : "Sign in or create an account"} with{" "}
      <b>{view.info.email}</b> to accept.
    </p>
  );
}

export function AuthShell({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  useDocumentTitle(`${title} - QA Task Manager`);
  return (
    <main className="auth" id="main" tabIndex={-1}>
      <div className="auth-box">
        <Wordmark first="QA" rest="Task Manager" />
        <h1>{title}</h1>
        <p>{lead}</p>
        {children}
      </div>
    </main>
  );
}

export function inviteQuery(code: string | null): string {
  return code ? `?invite=${encodeURIComponent(code)}` : "";
}

export function SwitchLink({ to, code, children }: { to: string; code: string | null; children: ReactNode }) {
  return <Link className="link-btn" to={`${to}${inviteQuery(code)}`}>{children}</Link>;
}
