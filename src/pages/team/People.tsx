import { useRef, useState } from "react";
import { UserError, friendlyError } from "../../lib/errors";
import { createLinkInvite, removeMember, setAccess, type PendingInvite, type Person } from "../../lib/people";
import { supabase } from "../../lib/supabase";
import { accessText, accessWords } from "../../lib/teams";
import { initials } from "../../team/Sidebar";
import { useTeam } from "../../team/TeamContext";
import { Button } from "../../ui/Button";
import { CheckField } from "../../ui/CheckField";
import { TextField } from "../../ui/Field";
import { FormDialog } from "../../ui/FormDialog";
import { useConfirm } from "../../ui/ConfirmDialog";
import { useToast } from "../../ui/Toast";
import { useUnsavedChanges } from "../../ui/unsaved";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function tasks(n: number): string {
  return `${n} ${n === 1 ? "task" : "tasks"}`;
}

type Props = {
  people: Person[];
  invites: PendingInvite[];
  taskCounts: Map<string, number>;
  /** Reloads the lists after a change. */
  onChanged: () => Promise<void>;
};

export function People({ people, invites, taskCounts, onChanged }: Props) {
  const { team, reload } = useTeam();
  const toast = useToast();
  const confirm = useConfirm();
  const busy = useRef(false);
  const [accessFor, setAccessFor] = useState<Person | null>(null);
  const [linkFor, setLinkFor] = useState<Person | null>(null);
  const admin = team.isAdmin;
  const inviteOf = (p: Person) => invites.find((i) => i.memberId === p.memberId);
  const anyNoAccount = people.some((p) => !p.email);

  async function remove(person: Person) {
    if (busy.current) return;
    const ok = await confirm({
      title: `Remove ${person.name} from ${team.name}?`,
      body: "They lose access to the team. Their past tasks stay, so old sprints keep their numbers.",
      confirmLabel: "Remove member",
      destructive: true,
    });
    if (!ok || busy.current) return;
    busy.current = true;
    try {
      await removeMember(supabase, person.memberId);
      toast(`${person.name} was removed from ${team.name}.`);
    } catch (e) {
      toast(friendlyError(e));
    } finally {
      busy.current = false;
    }
    await onChanged();
  }

  return (
    <section className="section" style={team.isAdmin ? undefined : { marginTop: 0 }} aria-labelledby="people-heading">
      <h2 id="people-heading">People</h2>
      <p className="section-note">
        Access can be Admin, Member, or both. <b>Admin</b> manages sprints, projects and people. <b>Member</b> logs their own tasks and capacity.
        {admin && anyNoAccount && " People imported from the spreadsheet have no account yet. Use Link email so they can sign in and keep their tasks."}
      </p>
      <div className="table-wrap">
        <table className="stack-table">
          <thead>
            <tr>
              <th scope="col">Person</th>
              <th scope="col">Email</th>
              <th scope="col">Access</th>
              <th scope="col" className="num">Tasks</th>
              <th scope="col"><span className="vh">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {people.map((p) => {
              const invite = inviteOf(p);
              return (
                <tr key={p.memberId}>
                  <td data-label="Person">
                    <span className="person-cell">
                      <span className="avatar" aria-hidden="true">{initials(p.name)}</span>
                      {p.name}
                      {p.isYou && <span className="tag tag-own">You</span>}
                    </span>
                  </td>
                  <td data-label="Email">
                    {p.email ?? (invite
                      ? <span>{invite.email}<br /><span className="muted">(invited, has not joined yet)</span></span>
                      : <span className="muted">No account yet</span>)}
                  </td>
                  <td data-label="Access">{accessText(p)}</td>
                  <td data-label="Tasks" className="num">{taskCounts.get(p.memberId) ?? 0}</td>
                  <td data-label="">
                    {admin && (
                      <div className="row-actions">
                        {!p.email && !invite && (
                          <Button small onClick={() => setLinkFor(p)} aria-label={`Link an email to ${p.name}`}>Link email</Button>
                        )}
                        <Button small onClick={() => setAccessFor(p)} aria-label={`Edit access for ${p.name}`}>Edit access</Button>
                        {!p.isYou && (
                          <Button small variant="danger-outline" onClick={() => void remove(p)} aria-label={`Remove ${p.name}`}>Remove</Button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {accessFor && (
        <AccessDialog
          person={accessFor}
          people={people}
          taskCount={taskCounts.get(accessFor.memberId) ?? 0}
          onClose={() => setAccessFor(null)}
          onStale={onChanged}
          onSaved={async (saved) => {
            // reload() refetches the page only when team.isAdmin changes, so refresh the lists here
            // unless the admin just gave up Admin (the page then must not run an admin-only fetch).
            if (accessFor.isYou) await reload();
            if (!accessFor.isYou || saved.isAdmin) await onChanged();
          }}
        />
      )}
      {linkFor && (
        <LinkDialog
          person={linkFor}
          people={people}
          invites={invites}
          taskCount={taskCounts.get(linkFor.memberId) ?? 0}
          onClose={() => setLinkFor(null)}
          onSaved={onChanged}
          onStale={onChanged}
        />
      )}
    </section>
  );
}

function AccessDialog({ person, people, taskCount, onClose, onSaved, onStale }: {
  person: Person;
  people: Person[];
  taskCount: number;
  onClose: () => void;
  onSaved: (saved: { isAdmin: boolean; isMember: boolean }) => Promise<void>;
  /** Called after a refusal because the list changed underneath, to reload it while the dialog stays open. */
  onStale: () => Promise<void>;
}) {
  const { team } = useTeam();
  const toast = useToast();
  const [isAdmin, setIsAdmin] = useState(person.isAdmin);
  const [isMember, setIsMember] = useState(person.isMember);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const lock = useRef(false);

  async function submit() {
    if (lock.current) return;
    if (!isAdmin && !isMember) {
      setError("Choose at least one: Admin or Member. To take someone out of the team, use Remove.");
      return;
    }
    const otherAdmins = people.some((p) => p.isAdmin && p.memberId !== person.memberId);
    if (person.isAdmin && !isAdmin && !otherAdmins) {
      setError(`${team.name} needs at least one admin. Give someone else Admin first.`);
      return;
    }
    setError("");
    lock.current = true;
    setPending(true);
    try {
      await setAccess(supabase, person.memberId, { isAdmin, isMember });
      toast(`Access saved: ${person.name} is now ${accessWords({ isAdmin, isMember })}.`);
      onClose();
      await onSaved({ isAdmin, isMember });
    } catch (e) {
      setError(friendlyError(e));
      lock.current = false;
      setPending(false);
      if (e instanceof UserError || (e as { code?: string } | null)?.code === "23514") await onStale();
    }
  }

  return (
    <FormDialog open title={`Access for ${person.name}`} submitLabel="Save access" pending={pending} error={error} onSubmit={() => void submit()} onClose={onClose}>
      <fieldset className="access-set">
        <legend className="vh">Access</legend>
        <CheckField label="Admin" hint="Manages sprints, projects and people." checked={isAdmin} onChange={(e) => { setIsAdmin(e.target.checked); setError(""); }} />
        <CheckField label="Member" hint="Logs their own tasks and capacity." checked={isMember} onChange={(e) => { setIsMember(e.target.checked); setError(""); }} />
      </fieldset>
      {taskCount > 0 && (
        <p className="hint">{person.name} has {tasks(taskCount)}. Without Member access they stay in the team's numbers, but cannot be added to or edited.</p>
      )}
    </FormDialog>
  );
}

function LinkDialog({ person, people, invites, taskCount, onClose, onSaved, onStale }: {
  person: Person;
  people: Person[];
  invites: PendingInvite[];
  taskCount: number;
  onClose: () => void;
  onSaved: () => Promise<void>;
  /** Called after a refusal because the list changed underneath, to reload it while the dialog stays open. */
  onStale: () => Promise<void>;
}) {
  const { team } = useTeam();
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const lock = useRef(false);
  const markClean = useUnsavedChanges(email !== "");

  async function submit() {
    if (lock.current) return;
    const clean = email.trim().toLowerCase();
    let problem = "";
    if (!EMAIL.test(clean)) problem = "Enter an email address like name@company.com.";
    else if (invites.some((i) => i.email.toLowerCase() === clean)) problem = "This email already has an invite.";
    else if (people.some((p) => p.email?.toLowerCase() === clean)) problem = "This email already belongs to someone in the team.";
    if (problem) {
      setError(problem);
      return;
    }
    setError("");
    lock.current = true;
    setPending(true);
    try {
      await createLinkInvite(supabase, team.id, person, clean);
      markClean();
      toast(`Invite created for ${person.name}. Copy its link and send it to them.`);
      onClose();
      await onSaved();
    } catch (e) {
      setError(friendlyError(e));
      lock.current = false;
      setPending(false);
      if (e instanceof UserError || (e as { code?: string } | null)?.code === "23514") await onStale();
    }
  }

  return (
    <FormDialog open title={`Link an email to ${person.name}`} submitLabel="Create invite" pending={pending} error={error} onSubmit={() => void submit()} onClose={() => { markClean(); onClose(); }}>
      <p>
        {person.name} has no account yet. Create an invite for their email, then send them its link. When they join {team.name} with it, they take over {person.name}'s {taskCount > 0 && `${tasks(taskCount)} and `}capacity.
      </p>
      <TextField label="Email" name="email" type="email" autoComplete="off" value={email} error="" onChange={(e) => { setEmail(e.target.value); setError(""); }} />
    </FormDialog>
  );
}
