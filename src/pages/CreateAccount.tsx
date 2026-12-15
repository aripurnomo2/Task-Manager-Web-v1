import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";
import { useSession } from "../auth/SessionProvider";
import { nextRouteAfterAuth } from "../auth/next-route";
import { useInvite } from "../auth/useInvite";
import { AUTH_COPY, signIn, signUp } from "../lib/auth";
import { supabase } from "../lib/supabase";
import { listMyTeams } from "../lib/teams";
import { friendlyError, UserError } from "../lib/errors";
import { Button } from "../ui/Button";
import { PasswordField, TextField } from "../ui/Field";
import { StateView } from "../ui/StateView";
import { AuthShell, InviteNotice, SwitchLink, inviteQuery } from "./AuthShell";

function ErrorText({ message, code }: { message: string; code: string | null }) {
  if (message !== AUTH_COPY.alreadyRegistered) return <>{message}</>;
  const [before, after] = message.split("Sign in");
  return <>{before}<Link to={`/sign-in${inviteQuery(code)}`}>Sign in</Link>{after}</>;
}

export function CreateAccount() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { session, loading } = useSession();
  const { code, view } = useInvite(params.get("invite"));
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [typedEmail, setTypedEmail] = useState<string | null>(null);

  if (loading) return <StateView state="loading" />;
  if (session) return <Navigate to={code ? `/teams${inviteQuery(code)}` : "/"} replace />;

  const email = typedEmail ?? (view.state === "found" ? view.info.email : "");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const address = String(form.get("email"));
    const password = String(form.get("password"));
    const name = String(form.get("name")).trim();
    const invalid = !name ? AUTH_COPY.blankName
      : !address.trim().includes("@") ? AUTH_COPY.badEmail
      : password.length < 8 ? AUTH_COPY.shortPassword
      : "";
    if (invalid) {
      setError(invalid);
      return;
    }
    setPending(true);
    setError("");
    const made = await signUp(supabase, name, address, password);
    if (!made.ok) {
      setError(made.message);
      setPending(false);
      return;
    }
    try {
      // Sign-up already starts a session when email confirmation is off; sign in covers the case where it does not.
      const { data } = await supabase.auth.getSession();
      if (!data.session) {
        const result = await signIn(supabase, address, password);
        if (!result.ok) throw new UserError(result.message);
      }
      navigate(nextRouteAfterAuth(await listMyTeams(supabase), code), { replace: true });
    } catch (e) {
      setError(friendlyError(e));
      setPending(false);
    }
  }

  return (
    <AuthShell title="Create an account" lead="You need a name, your work email and a password. No email is sent.">
      <InviteNotice view={view} signup />
      <form className="auth-panel" noValidate onSubmit={submit}>
        <TextField label="Name" name="name" autoComplete="name" />
        <TextField
          label="Work email" name="email" type="email" autoComplete="username"
          value={email} onChange={(e) => setTypedEmail(e.target.value)}
        />
        <PasswordField label="Password" name="password" autoComplete="new-password" hint="At least 8 characters." />
        <p className="form-error" role="alert"><ErrorText message={error} code={code} /></p>
        <Button type="submit" variant="primary" className="btn-block" pending={pending}>Create account</Button>
      </form>
      <div className="auth-foot">
        <span>Already have an account? <SwitchLink to="/sign-in" code={code}>Sign in</SwitchLink></span>
      </div>
    </AuthShell>
  );
}
