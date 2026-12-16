import type { SupabaseClient } from "@supabase/supabase-js";
import { UserError } from "./errors";
import type { Access } from "./teams";

export type Person = Access & { memberId: string; name: string; email: string | null; isYou: boolean };
export type PendingInvite = Access & { email: string; name: string; code: string; memberId: string | null };

/** Shown after a write matched nothing because the data changed; every caller reloads what it shows. */
export const STALE = "This was changed by someone else, and the page now shows the latest version. Check it and try again.";

async function myId(db: SupabaseClient): Promise<string | null> {
  const { data } = await db.auth.getSession();
  return data.session?.user.id ?? null;
}

type PersonRow = {
  id: string;
  name: string;
  profile_id: string | null;
  is_admin: boolean;
  is_member: boolean;
  profiles: { display_name: string; email: string } | null;
};

export async function listPeople(db: SupabaseClient, teamId: string): Promise<Person[]> {
  const me = await myId(db);
  const { data, error } = await db
    .from("team_members")
    .select("id, name, profile_id, is_admin, is_member, profiles!team_members_profile_id_fkey(display_name, email)")
    .eq("team_id", teamId)
    .eq("active", true);
  if (error) throw error;
  return ((data ?? []) as unknown as PersonRow[])
    .map((r) => ({
      memberId: r.id,
      name: r.profiles?.display_name ?? r.name,
      email: r.profiles?.email ?? null,
      isAdmin: r.is_admin,
      isMember: r.is_member,
      isYou: !!me && r.profile_id === me,
    }))
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}

export async function listInvites(db: SupabaseClient, teamId: string): Promise<PendingInvite[]> {
  const { data, error } = await db
    .from("team_invites")
    .select("email, name, code, member_id, is_admin, is_member")
    .eq("team_id", teamId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []).map((r) => ({
    email: r.email,
    name: r.name,
    code: r.code,
    memberId: r.member_id,
    isAdmin: r.is_admin,
    isMember: r.is_member,
  }));
}

export async function renameTeam(db: SupabaseClient, teamId: string, name: string): Promise<void> {
  const clean = name.trim();
  if (!clean) throw new UserError("Enter a team name.");
  const { data, error } = await db.from("teams").update({ name: clean }).eq("id", teamId).select("id");
  if (error) throw error;
  if (!data?.length) throw new UserError(STALE);
}

export async function setAccess(db: SupabaseClient, memberId: string, access: Access): Promise<void> {
  const { data, error } = await db
    .from("team_members")
    .update({ is_admin: access.isAdmin, is_member: access.isMember })
    .eq("id", memberId)
    .select("id");
  if (error) throw error;
  if (!data?.length) throw new UserError(STALE);
}

export async function removeMember(db: SupabaseClient, memberId: string): Promise<void> {
  const { data, error } = await db.from("team_members").update({ active: false }).eq("id", memberId).select("id");
  if (error) throw error;
  if (!data?.length) throw new UserError(STALE);
}

async function callInvite(
  db: SupabaseClient,
  teamId: string,
  name: string,
  email: string,
  access: Access,
  memberId: string | null,
): Promise<string> {
  const { data, error } = await db.rpc("create_invite", {
    p_team: teamId,
    p_name: name.trim(),
    p_email: email.trim().toLowerCase(),
    p_is_admin: access.isAdmin,
    p_is_member: access.isMember,
    p_member: memberId,
  });
  if (error) {
    if (error.code === "23505") throw new UserError("This email already has an invite.");
    throw error;
  }
  return data as string;
}

export function createInvite(
  db: SupabaseClient,
  teamId: string,
  input: { name: string; email: string } & Access,
): Promise<string> {
  return callInvite(db, teamId, input.name, input.email, input, null);
}

export function createLinkInvite(db: SupabaseClient, teamId: string, person: Person, email: string): Promise<string> {
  return callInvite(db, teamId, person.name, email, person, person.memberId);
}

export async function cancelInvite(db: SupabaseClient, teamId: string, email: string): Promise<void> {
  const { data, error } = await db
    .from("team_invites")
    .delete()
    .eq("team_id", teamId)
    .eq("email", email.trim().toLowerCase())
    .select("email");
  if (error) throw error;
  if (!data?.length) throw new UserError(STALE);
}

export function inviteLink(code: string, origin: string = window.location.origin): string {
  return `${origin}/join/${code}`;
}
