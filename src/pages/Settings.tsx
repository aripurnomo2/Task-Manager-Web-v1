import { useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { AUTH_COPY, changePassword } from "../lib/auth";
import { friendlyError } from "../lib/errors";
import { applyTheme, loadPrefs, savePrefs, type ListPref, type ThemePref } from "../lib/prefs";
import { updateDisplayName } from "../lib/profile";
import { supabase } from "../lib/supabase";
import { accessText } from "../lib/teams";
import { useTeam } from "../team/TeamContext";
import { Button } from "../ui/Button";
import { PasswordField, TextField } from "../ui/Field";
import { PageHeader } from "../ui/PageHeader";
import { useToast } from "../ui/Toast";
import { useUnsavedChanges } from "../ui/unsaved";
import { useDocumentTitle } from "../ui/useDocumentTitle";

const THEMES: { value: ThemePref; label: string }[] = [
  { value: "system", label: "Same as device" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

const LISTS: { value: ListPref; label: string; hint?: string }[] = [
  { value: "smart", label: "Unfinished tickets open", hint: "Tickets where every task is Done start closed. Default." },
  { value: "all", label: "All tickets open" },
  { value: "none", label: "All tickets closed", hint: "One line per task: owner, environment, status." },
];

type Saved = { name: string; theme: ThemePref; lists: ListPref };

export function Settings() {
  const { team, profile, reload } = useTeam();
  const toast = useToast();
  useDocumentTitle(`Settings - ${team.name} - QA Task Manager`);

  const [saved, setSaved] = useState<Saved>(() => ({ name: profile.displayName, ...loadPrefs(profile.id) }));
  const [name, setName] = useState(saved.name);
  const [theme, setTheme] = useState(saved.theme);
  const [lists, setLists] = useState(saved.lists);
  const [nameError, setNameError] = useState("");
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false);

  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [changing, setChanging] = useState(false);
  const changeLock = useRef(false);

  const dirty = name !== saved.name || theme !== saved.theme || lists !== saved.lists || current !== "" || next !== "";
  const markClean = useUnsavedChanges(dirty);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saveLock.current) return;
    const clean = name.trim();
    if (!clean) {
      setNameError(AUTH_COPY.blankName);
      document.getElementById("settings-name")?.focus();
      return;
    }
    setNameError("");
    saveLock.current = true;
    setSaving(true);
    try {
      await updateDisplayName(supabase, clean);
      savePrefs(profile.id, { theme, lists });
      applyTheme(theme);
      setName(clean);
      setSaved({ name: clean, theme, lists });
      markClean();
      toast("Settings saved.");
      await reload();
    } catch (e) {
      toast(friendlyError(e));
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }

  async function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (changeLock.current) return;
    changeLock.current = true;
    setChanging(true);
    setPasswordError("");
    const result = await changePassword(supabase, profile.email, current, next);
    if (result.ok) {
      setCurrent("");
      setNext("");
      toast("Password changed.");
    } else {
      setPasswordError(result.message);
    }
    changeLock.current = false;
    setChanging(false);
  }

  return (
    <>
      <PageHeader
        crumbs={[{ label: team.name, to: `/t/${team.id}` }, { label: "Settings" }]}
        title="Settings"
        description="Your name, how the app looks, and how task lists open. These apply to you only."
      />
      <form className="settings" noValidate onSubmit={save}>
        <div className="set-row">
          <h2 id="set-profile">Profile</h2>
          <div className="set-field">
            <TextField
              id="settings-name" label="Name" name="name" value={name} maxLength={40} autoComplete="name"
              error={nameError} onChange={(e) => { setName(e.target.value); setNameError(""); }}
            />
            <p className="set-note">Email: {profile.email}</p>
            <p className="set-note">
              Access in {team.name}: <b>{accessText({ isAdmin: team.isAdmin, isMember: team.isMember })}</b>.{" "}
              {team.isAdmin ? <>Change it on the <Link to={`/t/${team.id}/team`}>Team</Link> page.</> : "An admin can change it on the Team page."}
            </p>
          </div>
        </div>
        <div className="set-row" role="group" aria-labelledby="set-theme">
          <h2 id="set-theme">Theme</h2>
          <div className="set-field">
            <div className="seg">
              {THEMES.map((o) => (
                <label key={o.value}>
                  <input type="radio" name="theme" value={o.value} checked={theme === o.value} onChange={() => setTheme(o.value)} />
                  <span>{o.label}</span>
                </label>
              ))}
            </div>
            <p className="set-note">Same as device is the default: the app follows the light or dark setting of your computer or phone.</p>
          </div>
        </div>
        <div className="set-row" role="group" aria-labelledby="set-lists">
          <h2 id="set-lists">Task lists open with</h2>
          <div className="set-field set-radios">
            {LISTS.map((o) => (
              <label className="check" key={o.value}>
                <input type="radio" name="lists" value={o.value} checked={lists === o.value} onChange={() => setLists(o.value)} />
                <span>{o.label}{o.hint && <small>{o.hint}</small>}</span>
              </label>
            ))}
          </div>
        </div>
        <div className="set-foot">
          <Button type="submit" variant="primary" pending={saving}>Save settings</Button>
        </div>
      </form>

      <form className="settings" noValidate onSubmit={submitPassword}>
        <div className="set-row">
          <h2 id="set-password">Password</h2>
          <div className="set-field">
            <PasswordField label="Current password" name="current" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
            <PasswordField label="New password" name="next" autoComplete="new-password" hint="At least 8 characters." value={next} onChange={(e) => setNext(e.target.value)} />
            <p className="form-error" role="alert">{passwordError}</p>
          </div>
        </div>
        <div className="set-foot">
          <Button type="submit" pending={changing}>Change password</Button>
        </div>
      </form>
    </>
  );
}
