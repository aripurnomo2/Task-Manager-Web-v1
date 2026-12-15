import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { applyTheme, loadPrefs } from "../lib/prefs";
import { supabase } from "../lib/supabase";

type SessionState = { session: Session | null; loading: boolean };
const SessionContext = createContext<SessionState>({ session: null, loading: true });

export function useSession(): SessionState {
  return useContext(SessionContext);
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ session: null, loading: true });

  // onAuthStateChange reports INITIAL_SESSION first, then every sign-in, sign-out and token refresh.
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      // The saved theme belongs to the account, so the sign-in page goes back to the device setting.
      if (event === "SIGNED_OUT") applyTheme("system");
      // Apply it here, before any page loads, so a team page never paints in the device theme first.
      else if ((event === "INITIAL_SESSION" || event === "SIGNED_IN") && session?.user) applyTheme(loadPrefs(session.user.id).theme);
      setState({ session, loading: false });
    });
    return () => data.subscription.unsubscribe();
  }, []);

  return <SessionContext.Provider value={state}>{children}</SessionContext.Provider>;
}
