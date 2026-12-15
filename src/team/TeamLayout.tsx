import { useCallback, useEffect, useMemo, useState } from "react";
import { Outlet, useNavigate, useParams } from "react-router";
import { friendlyError } from "../lib/errors";
import { applyTheme, loadPrefs } from "../lib/prefs";
import { getProfile, type Profile } from "../lib/profile";
import { supabase } from "../lib/supabase";
import { getMembership, type Membership } from "../lib/teams";
import { StateView } from "../ui/StateView";
import { useToast } from "../ui/Toast";
import { Sidebar } from "./Sidebar";
import { TeamContext, type TeamValue } from "./TeamContext";

type Loaded = { team: Membership; profile: Profile };

/** Loads the open team and the person, then frames the pages under /t/:teamId. */
export function TeamLayout() {
  const { teamId = "" } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);

  // One fetch for both load and reload; null means the person is no longer an active member.
  const fetchAll = useCallback(async (): Promise<Loaded | null> => {
    const [team, profile] = await Promise.all([getMembership(supabase, teamId), getProfile(supabase)]);
    return team ? { team, profile } : null;
  }, [teamId]);

  const gone = useCallback(() => {
    toast("You no longer have access to that team.");
    navigate("/teams", { replace: true });
  }, [toast, navigate]);

  useEffect(() => {
    let live = true;
    fetchAll().then(
      (result) => {
        if (!live) return;
        if (result) setLoaded(result);
        else gone();
      },
      (e) => { if (live) setError(friendlyError(e)); },
    );
    return () => { live = false; };
  }, [fetchAll, gone, attempt]);

  const profileId = loaded?.profile.id;
  useEffect(() => {
    if (profileId) applyTheme(loadPrefs(profileId).theme);
  }, [profileId]);

  const reload = useCallback(async () => {
    const result = await fetchAll();
    if (result) setLoaded(result);
    else gone();
  }, [fetchAll, gone]);

  const value = useMemo<TeamValue | null>(() => (loaded ? { ...loaded, reload } : null), [loaded, reload]);

  if (error) return <StateView state="error" message={error} onRetry={() => { setError(null); setAttempt((n) => n + 1); }} />;
  if (!loaded || !value || loaded.team.id !== teamId) return <StateView state="loading" />;

  return (
    <TeamContext.Provider value={value}>
      <div className="layout">
        <Sidebar team={loaded.team} profile={loaded.profile} onDrawerChange={setDrawerOpen} />
        <div className="content" inert={drawerOpen}>
          <main id="main" tabIndex={-1}><Outlet /></main>
        </div>
      </div>
    </TeamContext.Provider>
  );
}
