import { useEffect, useState } from "react";
import { createBrowserRouter, Outlet, useNavigate } from "react-router";
import { RequireAuth } from "./auth/RequireAuth";
import { nextRouteAfterAuth } from "./auth/next-route";
import { friendlyError } from "./lib/errors";
import { supabase } from "./lib/supabase";
import { listMyTeams } from "./lib/teams";
import { ChooseTeam } from "./pages/ChooseTeam";
import { CreateAccount } from "./pages/CreateAccount";
import { JoinLink } from "./pages/JoinLink";
import { NotFound } from "./pages/NotFound";
import { SignIn } from "./pages/SignIn";
import { TeamStub } from "./pages/Stubs";
import { StateView } from "./ui/StateView";
import { UnsavedProvider } from "./ui/unsaved";

function Root() {
  return <UnsavedProvider><Outlet /></UnsavedProvider>;
}

/** "/": signed in goes to the only team or Choose a team; signed out goes to Sign in (RequireAuth). */
function Home() {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    listMyTeams(supabase).then(
      (teams) => { if (live) navigate(nextRouteAfterAuth(teams, null), { replace: true }); },
      (e) => { if (live) setError(friendlyError(e)); },
    );
    return () => { live = false; };
  }, [navigate, attempt]);
  if (error) return <StateView state="error" message={error} onRetry={() => { setError(null); setAttempt((n) => n + 1); }} />;
  return <StateView state="loading" />;
}

export const router = createBrowserRouter([
  {
    element: <Root />,
    children: [
      { path: "/", element: <RequireAuth><Home /></RequireAuth> },
      { path: "/sign-in", element: <SignIn /> },
      { path: "/create-account", element: <CreateAccount /> },
      { path: "/join/:code", element: <JoinLink /> },
      { path: "/teams", element: <RequireAuth><ChooseTeam /></RequireAuth> },
      { path: "/t/:teamId/*", element: <RequireAuth><TeamStub /></RequireAuth> },
      { path: "*", element: <NotFound /> },
    ],
  },
]);

