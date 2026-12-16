import { useEffect, useState } from "react";
import { createBrowserRouter, Outlet, useNavigate } from "react-router";
import { RequireAuth } from "./auth/RequireAuth";
import { nextRouteAfterAuth } from "./auth/next-route";
import { friendlyError } from "./lib/errors";
import { supabase } from "./lib/supabase";
import { listMyTeams } from "./lib/teams";
import { Capacity } from "./pages/Capacity";
import { ChooseTeam } from "./pages/ChooseTeam";
import { CreateAccount } from "./pages/CreateAccount";
import { Dashboard } from "./pages/Dashboard";
import { JoinLink } from "./pages/JoinLink";
import { MyWork } from "./pages/MyWork";
import { NotFound } from "./pages/NotFound";
import { Settings } from "./pages/Settings";
import { Sprints } from "./pages/Sprints";
import { TaskPage } from "./pages/TaskPage";
import { Team } from "./pages/Team";
import { Ticket } from "./pages/Ticket";
import { SignIn } from "./pages/SignIn";
import { Placeholder } from "./pages/Placeholder";
import { TeamLayout } from "./team/TeamLayout";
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
      {
        path: "/t/:teamId",
        element: <RequireAuth><TeamLayout /></RequireAuth>,
        children: [
          { index: true, element: <Dashboard /> },
          { path: "my-work", element: <MyWork /> },
          // Keyed so moving between the two lists starts fresh state (filters are per track).
          { path: "qa", element: <TaskPage key="qa" track="qa" /> },
          { path: "automation", element: <TaskPage key="automation" track="automation" /> },
          // Links encode the code; the page reads it decoded and matches it in any letter case.
          { path: "ticket/:code", element: <Ticket /> },
          { path: "capacity", element: <Capacity /> },
          { path: "export", element: <Placeholder title="Export" /> },
          { path: "sprints", element: <Sprints /> },
          { path: "team", element: <Team /> },
          { path: "settings", element: <Settings /> },
        ],
      },
      { path: "*", element: <NotFound /> },
    ],
  },
]);

