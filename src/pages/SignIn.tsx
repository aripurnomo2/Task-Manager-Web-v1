import { useState, type FormEvent } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router";
import { useSession } from "../auth/SessionProvider";
import { nextRouteAfterAuth } from "../auth/next-route";
import { useInvite } from "../auth/useInvite";
import { signIn } from "../lib/auth";
import { supabase } from "../lib/supabase";
import { listMyTeams } from "../lib/teams";
import { friendlyError } from "../lib/errors";
import { Button } from "../ui/Button";
import { PasswordField, TextField } from "../ui/Field";
import { StateView } from "../ui/StateView";
import { AuthShell, InviteNotice, SwitchLink, inviteQuery } from "./AuthShell";

export function SignIn() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { session, loading } = useSession();
  const { code, view } = useInvite(params.get("invite"));
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  if (loading) return <StateView state="loading" />;
  if (session) return <Navigate to={code ? `/teams${inviteQuery(code)}` : "/"} replace />;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    const result = await signIn(supabase, String(form.get("email")), String(form.get("password")));
    if (!result.ok) {
      setError(result.message);
      setPending(false);
      return;
    }
    try {
      navigate(nextRouteAfterAuth(await listMyTeams(supabase), code), { replace: true });
    } catch (e) {
      setError(friendlyError(e));
      setPending(false);
    }
  }

  return (
    <AuthShell title="Sign in" lead="Use your work email and password.">
      <InviteNotice view={view} signup={false} />
      <form className="auth-panel" noValidate onSubmit={submit}>
        <TextField label="Work email" name="email" type="email" autoComplete="username" />
        <PasswordField label="Password" name="password" autoComplete="current-password" />
        <p className="form-error" role="alert">{error}</p>
        <Button type="submit" variant="primary" className="btn-block" pending={pending}>Sign in</Button>
        <p className="hint">Forgot your password? Ask the person who runs this site to reset it. Reset by email is not available yet.</p>
      </form>
      <div className="auth-foot">
        <span>No account yet? <SwitchLink to="/create-account" code={code}>Create an account</SwitchLink></span>
      </div>
    </AuthShell>
  );
}
