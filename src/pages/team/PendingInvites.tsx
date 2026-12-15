import { useRef } from "react";
import { friendlyError } from "../../lib/errors";
import { cancelInvite, inviteLink, type PendingInvite } from "../../lib/people";
import { supabase } from "../../lib/supabase";
import { accessText } from "../../lib/teams";
import { useTeam } from "../../team/TeamContext";
import { Button } from "../../ui/Button";
import { useToast } from "../../ui/Toast";

type Props = {
  invites: PendingInvite[];
  /** Reloads the lists after a change. */
  onChanged: () => Promise<void>;
};

export function PendingInvites({ invites, onChanged }: Props) {
  const { team } = useTeam();
  const toast = useToast();
  const busy = useRef(false);
  if (invites.length === 0) return null;

  async function copy(invite: PendingInvite) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("No clipboard.");
      await navigator.clipboard.writeText(inviteLink(invite.code));
      toast(`Invite link copied. Send it to ${invite.name}.`);
    } catch {
      toast(`Could not copy the link. Send the invite code ${invite.code} instead.`);
    }
  }

  async function cancel(invite: PendingInvite) {
    if (busy.current) return;
    busy.current = true;
    try {
      await cancelInvite(supabase, team.id, invite.email);
      toast("Invite cancelled.");
    } catch (e) {
      toast(friendlyError(e));
    } finally {
      busy.current = false;
    }
    await onChanged();
  }

  return (
    <section className="subsection" aria-labelledby="pending-invites-heading">
      <h3 id="pending-invites-heading">Pending invitations</h3>
      <div className="table-wrap">
        <table className="stack-table">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Email</th>
              <th scope="col">Access</th>
              <th scope="col">Invite code</th>
              <th scope="col"><span className="vh">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {invites.map((i) => (
              <tr key={i.email}>
                <td data-label="Name">{i.name}{i.memberId && <span className="muted"> (already in the team)</span>}</td>
                <td data-label="Email">{i.email}</td>
                <td data-label="Access">{accessText(i)}</td>
                <td data-label="Invite code"><span className="invite-code">{i.code}</span></td>
                <td data-label="">
                  <div className="row-actions">
                    <Button small onClick={() => void copy(i)} aria-label={`Copy the invite link for ${i.name}`}>Copy invite link</Button>
                    <Button small onClick={() => void cancel(i)}>Cancel invite</Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
