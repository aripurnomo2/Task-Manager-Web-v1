import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { parseInviteCode, viewInvite, type InviteInfo } from "../lib/teams";

export type InviteView = { state: "none" } | { state: "loading" } | { state: "gone" } | { state: "found"; info: InviteInfo };

/** Looks up the invite named by `?invite=`. A code that cannot be read counts as gone. */
export function useInvite(rawCode: string | null): { code: string | null; view: InviteView } {
  const code = rawCode === null ? null : parseInviteCode(rawCode);
  const [found, setFound] = useState<{ code: string; info: InviteInfo | null } | null>(null);

  useEffect(() => {
    if (!code) return;
    let live = true;
    viewInvite(supabase, code).then(
      (info) => { if (live) setFound({ code, info }); },
      () => { if (live) setFound({ code, info: null }); },
    );
    return () => { live = false; };
  }, [code]);

  if (rawCode === null) return { code: null, view: { state: "none" } };
  if (!code) return { code: null, view: { state: "gone" } };
  if (!found || found.code !== code) return { code, view: { state: "loading" } };
  return { code, view: found.info ? { state: "found", info: found.info } : { state: "gone" } };
}
