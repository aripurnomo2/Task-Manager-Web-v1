import { useRef, useState, type FormEvent } from "react";
import { UserError, friendlyError } from "../../lib/errors";
import { renameTeam } from "../../lib/people";
import { supabase } from "../../lib/supabase";
import { useTeam } from "../../team/TeamContext";
import { Button } from "../../ui/Button";
import { TextField } from "../../ui/Field";
import { useToast } from "../../ui/Toast";
import { useUnsavedChanges } from "../../ui/unsaved";

export function TeamName() {
  const { team, reload } = useTeam();
  const toast = useToast();
  const [name, setName] = useState(team.name);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const markClean = useUnsavedChanges(name !== team.name);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const clean = name.trim();
    if (!clean) {
      setError("Enter a team name.");
      document.getElementById("team-name")?.focus();
      return;
    }
    setError("");
    lock.current = true;
    setSaving(true);
    try {
      await renameTeam(supabase, team.id, clean);
      setName(clean);
      markClean();
      toast("Team name saved.");
      await reload();
    } catch (e) {
      if (e instanceof UserError) {
        // The team is gone or this person is no longer an admin: reloading hides the form or leaves the team,
        // so the message goes in a toast instead of under the field.
        toast(e.message);
        await reload().catch((r: unknown) => toast(friendlyError(r)));
      } else {
        setError(friendlyError(e));
      }
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }

  return (
    <section className="section" style={{ marginTop: 0 }} aria-labelledby="team-name-heading">
      <h2 id="team-name-heading">Team name</h2>
      <form className="inline-form" noValidate onSubmit={save}>
        <TextField
          id="team-name" label="Name" name="name" value={name} autoComplete="off" error={error}
          onChange={(e) => { setName(e.target.value); setError(""); }}
        />
        <Button type="submit" pending={saving}>Save name</Button>
      </form>
    </section>
  );
}
