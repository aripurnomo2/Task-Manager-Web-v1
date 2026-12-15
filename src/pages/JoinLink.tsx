import { Navigate, useParams } from "react-router";
import { useSession } from "../auth/SessionProvider";
import { parseInviteCode } from "../lib/teams";
import { StateView } from "../ui/StateView";

/** /join/<code>: hands the code to Sign in or Choose a team. Garbage codes end up on Sign in with the "gone" note. */
export function JoinLink() {
  const { code: raw = "" } = useParams();
  const { session, loading } = useSession();
  if (loading) return <StateView state="loading" />;
  const code = parseInviteCode(raw) ?? raw;
  const query = `?invite=${encodeURIComponent(code)}`;
  return <Navigate to={`${session ? "/teams" : "/sign-in"}${query}`} replace />;
}
