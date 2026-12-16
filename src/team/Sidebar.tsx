import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { Link, NavLink } from "react-router";
import { signOut } from "../lib/auth";
import { friendlyError } from "../lib/errors";
import type { Profile } from "../lib/profile";
import { supabase } from "../lib/supabase";
import type { Membership } from "../lib/teams";
import { Button } from "../ui/Button";
import { useToast } from "../ui/Toast";
import { useDiscardGuard } from "../ui/unsaved";
import { useSprintChoice } from "./SprintChoice";

const NARROW = "(max-width: 899px)";

export function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).map((p) => p[0]).join("").slice(0, 2).toUpperCase();
}

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => typeof matchMedia === "function" && matchMedia(NARROW).matches);
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const query = matchMedia(NARROW);
    const update = () => setNarrow(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return narrow;
}

function Item({ team, to, label, count }: { team: Membership; to: string; label: string; count?: number | null }) {
  return (
    <li>
      <NavLink to={`/t/${team.id}${to}`} end>
        <span>{label}</span>
        {count != null && <span className="nav-count">{count} open</span>}
      </NavLink>
    </li>
  );
}

/**
 * The mobile bar, the navigation column and, below 900px, the drawer with its scrim.
 * onDrawerChange tells the layout when the drawer covers the page so it can make the page inert.
 */
export function Sidebar({ team, profile, onDrawerChange }: {
  team: Membership;
  profile: Profile;
  onDrawerChange?: (open: boolean) => void;
}) {
  const toast = useToast();
  const guard = useDiscardGuard();
  const { openCounts } = useSprintChoice();
  const narrow = useNarrow();
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLButtonElement>(null);
  const aside = useRef<HTMLElement>(null);
  const [signingOut, setSigningOut] = useState(false);
  const drawerOpen = open && narrow;
  // Animate only after a user action; crossing 900px resets it so the closed drawer never slides.
  const [slide, setSlide] = useState(false);
  const [wasNarrow, setWasNarrow] = useState(narrow);
  if (wasNarrow !== narrow) {
    setWasNarrow(narrow);
    setSlide(false);
  }

  useEffect(() => { onDrawerChange?.(drawerOpen); }, [drawerOpen, onDrawerChange]);

  // The class only has to live as long as the 0.2 s slide; left on, a later width change would animate.
  useEffect(() => {
    if (!slide) return;
    const timer = setTimeout(() => setSlide(false), 300);
    return () => clearTimeout(timer);
  }, [slide]);

  const closeAndFocusMenu = useCallback(() => {
    setSlide(true);
    setOpen(false);
    menu.current?.focus();
  }, []);

  useEffect(() => {
    if (!drawerOpen) return;
    aside.current?.querySelector<HTMLElement>("a, button")?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector("dialog[open]")) closeAndFocusMenu();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawerOpen, closeAndFocusMenu]);

  function onAsideClick(event: MouseEvent) {
    if (!drawerOpen || !(event.target as HTMLElement).closest("a")) return;
    setSlide(true);
    setOpen(false);
  }

  async function onSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      if (!(await guard())) return;
      await signOut(supabase);
    } catch (e) {
      toast(friendlyError(e));
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <>
      <div className="mobilebar">
        <p className="wordmark"><span className="wordmark-mark">QA</span><span>{team.name}</span></p>
        <Button ref={menu} aria-expanded={drawerOpen} aria-controls="sidebar" onClick={() => { setSlide(true); setOpen((o) => !o); }}>Menu</Button>
      </div>
      <aside className={`sidebar${drawerOpen ? " open" : ""}${slide ? " slide" : ""}`} id="sidebar" aria-label="Team and navigation" ref={aside} onClick={onAsideClick}>
        <div className="team-head">
          <p className="wordmark"><span className="wordmark-mark">QA</span><span>{team.name}</span></p>
          <Link className="btn btn-small" to="/teams" aria-label="Switch team">Switch</Link>
        </div>
        <nav aria-label="Main">
          <ul className="nav-list">
            <Item team={team} to="" label="Dashboard" />
            {team.isMember && <Item team={team} to="/my-work" label="My work" count={openCounts?.mine} />}
            <Item team={team} to="/qa" label="QA tasks" count={openCounts?.qa} />
            <Item team={team} to="/automation" label="Automation" count={openCounts?.automation} />
          </ul>
          <ul className="nav-list">
            <Item team={team} to="/capacity" label="Capacity" />
            <Item team={team} to="/export" label="Export" />
            {team.isAdmin && <Item team={team} to="/sprints" label="Sprints" />}
            <Item team={team} to="/team" label="Team" />
            <Item team={team} to="/settings" label="Settings" />
          </ul>
        </nav>
        <div className="sidebar-foot">
          <span className="me"><span className="avatar" aria-hidden="true">{initials(profile.displayName)}</span><b>{profile.displayName}</b></span>
          <Button small pending={signingOut} onClick={onSignOut}>Sign out</Button>
        </div>
      </aside>
      <button type="button" className="scrim" aria-label="Close menu" tabIndex={-1} hidden={!drawerOpen} onClick={closeAndFocusMenu} />
    </>
  );
}
