import { useRef, useState, type FormEvent } from "react";
import { friendlyError } from "../../lib/errors";
import { createInvite, type PendingInvite, type Person } from "../../lib/people";
import { supabase } from "../../lib/supabase";
import { useTeam } from "../../team/TeamContext";
import { Button } from "../../ui/Button";
import { TextField } from "../../ui/Field";
import { useToast } from "../../ui/Toast";
import { useUnsavedChanges } from "../../ui/unsaved";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

type Props = {
  people: Person[];
  invites: PendingInvite[];
  /** Reloads the lists after a change. */
  onChanged: () => Promise<void>;
};

export function InviteForm({ people, invites, onChanged }: Props) {
  const { team } = useTeam();
  const toast = useToast();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);
  const [isMember, setIsMember] = useState(true);
  const [problems, setProblems] = useState({ name: false, email: false, message: "" });
  const [pending, setPending] = useState(false);
  const lock = useRef(false);
  const markClean = useUnsavedChanges(name !== "" || email !== "" || isAdmin || !isMember);

  const clear = () => setProblems({ name: false, email: false, message: "" });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const cleanName = name.trim();
    const cleanEmail = email.trim();
    const messages: string[] = [];
    let badName = false;
    let badEmail = false;
    // A person imported without an account is linked, not invited again, or they would be in the team twice.
    const noAccount = people.find((p) => p.email === null && same(p.name, cleanName));
    if (!cleanName) {
      badName = true;
      messages.push("Enter a name.");
    } else if (noAccount) {
      badName = true;
      messages.push(`${noAccount.name} is already in this team without an account. Use Link email on their row instead.`);
    }
    if (!EMAIL.test(cleanEmail)) {
      badEmail = true;
      messages.push("Enter a valid email.");
    } else if (invites.some((i) => same(i.email, cleanEmail))) {
      badEmail = true;
      messages.push("This email already has an invite.");
    } else if (people.some((p) => p.email !== null && same(p.email, cleanEmail))) {
      badEmail = true;
      messages.push("This person is already in the team.");
    }
    if (!isAdmin && !isMember) messages.push("Choose at least one access: Admin or Member.");
    if (messages.length) {
      setProblems({ name: badName, email: badEmail, message: messages.join(" ") });
      const target = badName ? "invite-name" : badEmail ? "invite-email" : "invite-member";
      document.getElementById(target)?.focus();
      return;
    }
    clear();
    lock.current = true;
    setPending(true);
    try {
      await createInvite(supabase, team.id, { name: cleanName, email: cleanEmail, isAdmin, isMember });
    } catch (e) {
      setProblems({ name: false, email: false, message: friendlyError(e) });
      lock.current = false;
      setPending(false);
      return;
    }
    setName("");
    setEmail("");
    setIsAdmin(false);
    setIsMember(true);
    markClean();
    toast(`Invite created for ${cleanName}. Copy its link and send it to them.`);
    lock.current = false;
    setPending(false);
    await onChanged();
  }

  return (
    <section className="subsection" aria-labelledby="invite-heading">
      <h3 id="invite-heading">Invite someone</h3>
      <form className="inline-form" noValidate onSubmit={submit}>
        <TextField id="invite-name" label="Name" name="name" autoComplete="off" value={name} invalid={problems.name} alertId="invite-error"
          onChange={(e) => { setName(e.target.value); clear(); }} />
        <TextField id="invite-email" label="Email" name="email" type="email" autoComplete="off" value={email} invalid={problems.email} alertId="invite-error"
          onChange={(e) => { setEmail(e.target.value); clear(); }} />
        <fieldset className="access-pick">
          <legend>Access</legend>
          <label className="check"><input type="checkbox" checked={isAdmin} onChange={(e) => { setIsAdmin(e.target.checked); clear(); }} /> Admin</label>
          <label className="check"><input id="invite-member" type="checkbox" checked={isMember} onChange={(e) => { setIsMember(e.target.checked); clear(); }} /> Member</label>
        </fieldset>
        <Button type="submit" variant="blue" pending={pending}>Create invite</Button>
        {problems.message && <p className="form-error" id="invite-error" role="alert">{problems.message}</p>}
      </form>
    </section>
  );
}
