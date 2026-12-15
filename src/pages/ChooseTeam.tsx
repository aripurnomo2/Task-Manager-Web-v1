import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useSession } from "../auth/SessionProvider";
import { useInvite } from "../auth/useInvite";
import { signOut } from "../lib/auth";
import { friendlyError } from "../lib/errors";
import { getProfile } from "../lib/profile";
import { supabase } from "../lib/supabase";
import {
  accessText, accessWords, acceptInvite, createTeam, declineInvite, inviteMessage, listMyTeams,
  type InviteInfo, type MyTeam,
} from "../lib/teams";
import { Button } from "../ui/Button";
import { TextField } from "../ui/Field";
import { StateView } from "../ui/StateView";
import { useToast } from "../ui/Toast";
import { useDocumentTitle } from "../ui/useDocumentTitle";
import { Wordmark } from "../ui/Wordmark";

const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

function wrongEmailText(email: string) {
  return `This invite is for ${email}. Sign out and use that email to join.`;
}

function InviteCard({ code, info, fits, onGone }: { code: string; info: InviteInfo; fits: boolean; onGone: () => void }) {
  const navigate = useNavigate();
  const toast = useToast();
  const busy = useRef(false);
  const [pending, setPending] = useState<"join" | "decline" | null>(null);
  const [error, setError] = useState("");

  async function run(kind: "join" | "decline") {
    if (busy.current) return;
    busy.current = true;
    setPending(kind);
    setError("");
    try {
      const outcome = await (kind === "join" ? acceptInvite : declineInvite)(supabase, code);
      if (outcome === "joined") {
        navigate(`/t/${info.teamId}`);
        return;
      }
      if (outcome === "declined") {
        toast("Invite declined.");
        onGone();
        return;
      }
      setError(outcome === "wrong_email" ? wrongEmailText(info.email) : inviteMessage(outcome));
    } catch (e) {
      setError(friendlyError(e));
    }
    busy.current = false;
    setPending(null);
  }

  return (
    <div className="team-row">
      <span>
        <b>{info.teamName}</b>
        <small>
          Invited as {accessText(info).toLowerCase()}
          {fits ? "" : `. ${wrongEmailText(info.email)}`}
        </small>
        {error && <small className="form-error" role="alert">{error}</small>}
      </span>
      {fits && (
        <span className="row-actions">
          <Button small disabled={pending !== null} pending={pending === "decline"} onClick={() => run("decline")}>Decline</Button>
          <Button small variant="blue" disabled={pending !== null} pending={pending === "join"} onClick={() => run("join")}>Join team</Button>
        </span>
      )}
    </div>
  );
}

export function ChooseTeam() {
  useDocumentTitle("Choose a team - QA Task Manager");
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { session } = useSession();
  const [teams, setTeams] = useState<MyTeam[] | null>(null);
  const [profileName, setProfileName] = useState("");
  const [leaveError, setLeaveError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [pasted, setPasted] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [teamName, setTeamName] = useState("");
  const [createError, setCreateError] = useState("");
  const [creating, setCreating] = useState(false);
  const creatingNow = useRef(false);

  const fromLink = useInvite(params.get("invite"));
  const fromForm = useInvite(pasted);

  useEffect(() => {
    let live = true;
    // The profile holds the current name (Settings edits it); a failure only costs the greeting its name.
    Promise.all([listMyTeams(supabase), getProfile(supabase).then((p) => p.displayName, () => "")]).then(
      ([list, displayName]) => { if (live) { setProfileName(displayName); setTeams(list); } },
      (e) => { if (live) setLoadError(friendlyError(e)); },
    );
    return () => { live = false; };
  }, [attempt]);

  const dismiss = useCallback((code: string) => setDismissed((d) => [...d, code]), []);

  if (loadError) {
    return <StateView state="error" message={loadError} onRetry={() => { setLoadError(""); setAttempt((n) => n + 1); }} />;
  }
  if (!teams) return <StateView state="loading" />;

  const myEmail = (session?.user.email ?? "").toLowerCase();
  const name = profileName || session?.user.email || "";
  const cards = [fromLink, fromForm].flatMap(({ code, view }) =>
    code && view.state === "found" && !dismissed.includes(code) ? [{ code, info: view.info }] : [],
  ).filter((card, i, all) => all.findIndex((c) => c.code === card.code) === i);
  const linkGone = fromLink.view.state === "gone" ? inviteMessage("not_found") : "";
  const formGone = pasted !== null && fromForm.view.state === "gone" ? inviteMessage("not_found") : "";

  async function submitTeam(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creatingNow.current) return;
    creatingNow.current = true;
    setCreating(true);
    setCreateError("");
    try {
      navigate(`/t/${await createTeam(supabase, teamName)}`);
      return;
    } catch (e) {
      setCreateError(friendlyError(e));
    }
    creatingNow.current = false;
    setCreating(false);
  }

  async function leave() {
    setLeaveError("");
    try {
      await signOut(supabase);
      navigate("/sign-in");
    } catch (e) {
      setLeaveError(friendlyError(e));
    }
  }

  return (
    <main className="auth" id="main" tabIndex={-1}>
      <div className="auth-box wide">
        <Wordmark first="QA" rest="Task Manager" />
        <h1>Choose a team</h1>
        <p>Signed in as {name}. Each team only sees its own data.</p>
        {linkGone && <p className="auth-note" role="status">{linkGone}</p>}

        <div className="auth-panel">
          <h2>Your teams</h2>
          {teams.length > 0 ? (
            <div className="team-list">
              {teams.map((t) => (
                <div className="team-row" key={t.id}>
                  <span>
                    <b>{t.name}</b>
                    <small>{people(t.people)}, you are {accessWords(t)}</small>
                  </span>
                  <Button small variant="blue" aria-label={`Open ${t.name}`} onClick={() => navigate(`/t/${t.id}`)}>Open</Button>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted">
              {cards.length > 0
                ? "You are not in a team yet. Join a team that invited you, or create your own."
                : "You are not in a team yet. Paste an invite link below, or create your own team."}
            </p>
          )}
          {cards.length > 0 && (
            <>
              <h2>Invitations</h2>
              <div className="team-list">
                {cards.map(({ code, info }) => (
                  <InviteCard
                    key={code}
                    code={code}
                    info={info}
                    fits={info.email.toLowerCase() === myEmail}
                    onGone={() => dismiss(code)}
                  />
                ))}
              </div>
            </>
          )}
        </div>

        <form className="auth-panel" noValidate onSubmit={(e) => {
          e.preventDefault();
          setPasted(String(new FormData(e.currentTarget).get("code") ?? ""));
        }}>
          <h2>Join a team</h2>
          <TextField label="Invite link or code" name="code" autoComplete="off" hint="A team admin sends you this link. It works once." />
          <p className="form-error" role="alert">{formGone}</p>
          <Button type="submit">Find invitation</Button>
        </form>

        <form className="auth-panel" noValidate onSubmit={submitTeam}>
          <h2>Create a team</h2>
          <TextField
            label="Team name"
            name="name"
            autoComplete="off"
            placeholder="For example: Portament QA"
            value={teamName}
            onChange={(e) => setTeamName(e.target.value)}
          />
          <p className="form-error" role="alert">{createError}</p>
          <Button type="submit" variant="primary" pending={creating}>Create team</Button>
          <small className="hint">You become the admin of the new team.</small>
        </form>

        <div className="auth-foot">
          <button type="button" className="link-btn" onClick={leave}>Sign out</button>
          <p className="form-error" role="alert">{leaveError}</p>
        </div>
      </div>
    </main>
  );
}
