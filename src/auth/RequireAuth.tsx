import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { StateView } from "../ui/StateView";
import { useSession } from "./SessionProvider";

export function RequireAuth({ children }: { children: ReactNode }) {
  const { session, loading } = useSession();
  const { search } = useLocation();
  if (loading) return <StateView state="loading" />;
  if (!session) {
    const invite = new URLSearchParams(search).get("invite");
    return <Navigate to={invite ? `/sign-in?invite=${encodeURIComponent(invite)}` : "/sign-in"} replace />;
  }
  return <>{children}</>;
}
