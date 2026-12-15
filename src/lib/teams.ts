import type { SupabaseClient } from "@supabase/supabase-js";
import { UserError } from "./errors";

export type Access = { isAdmin: boolean; isMember: boolean };
export type MyTeam = Access & { id: string; name: string; people: number };
export type Membership = MyTeam & { memberId: string };
export type InviteInfo = Access & { teamId: string; teamName: string; email: string };
export type InviteOutcome =
  | "joined" | "declined" | "not_found" | "wrong_email" | "already_member" | "member_linked" | "too_many_attempts";

const OUTCOMES: InviteOutcome[] = [
  "joined", "declined", "not_found", "wrong_email", "already_member", "member_linked", "too_many_attempts",
];

async function myId(db: SupabaseClient): Promise<string> {
  const { data } = await db.auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new UserError("Sign in to continue.");
  return id;
}

async function countPeople(db: SupabaseClient, teamIds: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (teamIds.length === 0) return counts;
  const { data, error } = await db.from("team_members").select("team_id").in("team_id", teamIds).eq("active", true);
  if (error) throw error;
  for (const r of data) counts.set(r.team_id, (counts.get(r.team_id) ?? 0) + 1);
  return counts;
}

type MemberRow = { id: string; team_id: string; is_admin: boolean; is_member: boolean; teams: { name: string } | null };

async function myRows(db: SupabaseClient, teamId?: string): Promise<MemberRow[]> {
  const uid = await myId(db);
  let q = db
    .from("team_members")
    .select("id, team_id, is_admin, is_member, teams!team_members_team_id_fkey(name)")
    .eq("profile_id", uid)
    .eq("active", true);
  if (teamId) q = q.eq("team_id", teamId);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as unknown as MemberRow[];
}

export async function listMyTeams(db: SupabaseClient): Promise<MyTeam[]> {
  const mine = await myRows(db);
  const counts = await countPeople(db, mine.map((r) => r.team_id));
  return mine
    .map((r) => ({
      id: r.team_id,
      name: r.teams?.name ?? "",
      people: counts.get(r.team_id) ?? 1,
      isAdmin: r.is_admin,
      isMember: r.is_member,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A team id that is not a UUID, or that PostgREST rejects as malformed (22P02), is no membership. */
export async function getMembership(db: SupabaseClient, teamId: string): Promise<Membership | null> {
  if (!UUID.test(teamId)) return null;
  let row: MemberRow | undefined;
  try {
    [row] = await myRows(db, teamId);
  } catch (e) {
    if ((e as { code?: string })?.code === "22P02") return null;
    throw e;
  }
  if (!row) return null;
  const counts = await countPeople(db, [teamId]);
  return {
    id: row.team_id,
    name: row.teams?.name ?? "",
    people: counts.get(teamId) ?? 1,
    isAdmin: row.is_admin,
    isMember: row.is_member,
    memberId: row.id,
  };
}

export async function createTeam(db: SupabaseClient, name: string): Promise<string> {
  const clean = name.trim();
  if (!clean) throw new UserError("Enter a team name.");
  const { data, error } = await db.rpc("create_team", { p_name: clean });
  if (error) throw error;
  return data as string;
}

export async function viewInvite(db: SupabaseClient, code: string): Promise<InviteInfo | null> {
  const { data, error } = await db.rpc("view_invite", { p_code: code });
  if (error) throw error;
  const r = (data as { team_id: string; team_name: string; email: string; is_admin: boolean; is_member: boolean }[])?.[0];
  if (!r) return null;
  return { teamId: r.team_id, teamName: r.team_name, email: r.email, isAdmin: r.is_admin, isMember: r.is_member };
}

async function inviteCall(db: SupabaseClient, fn: "accept_invite" | "decline_invite", code: string): Promise<InviteOutcome> {
  const { data, error } = await db.rpc(fn, { p_code: code });
  if (error) throw error;
  if (!OUTCOMES.includes(data as InviteOutcome)) throw new Error(`Unexpected invite outcome: ${String(data)}`);
  return data as InviteOutcome;
}

export const acceptInvite = (db: SupabaseClient, code: string) => inviteCall(db, "accept_invite", code);
export const declineInvite = (db: SupabaseClient, code: string) => inviteCall(db, "decline_invite", code);

const CODE = /^[A-Z0-9]{12}$/;

export function parseInviteCode(input: string): string | null {
  const text = input.trim();
  const fromPath = text.match(/^https?:\/\/[^/\s]+\/join\/([^/?#\s]+)\/?(?:[?#].*)?$/i);
  const raw = (fromPath ? fromPath[1] : text).replace(/[\s-]/g, "").toUpperCase();
  return CODE.test(raw) ? raw : null;
}

export function inviteMessage(outcome: InviteOutcome): string {
  switch (outcome) {
    case "not_found":
      return "This invite link was already used or cancelled. Ask the team admin for a new one.";
    case "wrong_email":
      return "This invite is for another email. Sign out and use that email to join.";
    case "already_member":
      return "You are already in this team.";
    case "member_linked":
      return "This invite is for a member who is already linked to another account. Ask the team admin for a new invite.";
    case "too_many_attempts":
      return "Too many invite codes tried. Wait an hour and try again.";
    case "declined":
      return "Invite declined.";
    case "joined":
      return "You joined the team.";
  }
}

export function accessText(a: Access): string {
  return a.isAdmin && a.isMember ? "Admin and member" : a.isAdmin ? "Admin" : "Member";
}

export function accessWords(a: Access): string {
  return a.isAdmin && a.isMember ? "an admin and member" : a.isAdmin ? "an admin" : "a member";
}
