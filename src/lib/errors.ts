// A message that is safe to show to the user as it is.
export class UserError extends Error {}

const NETWORK = "Could not reach the server. Check your connection and try again.";

export function friendlyError(e: unknown): string {
  if (e instanceof UserError) return e.message;
  if (e instanceof TypeError) return NETWORK;
  const err = (e ?? {}) as { code?: string; message?: string; name?: string };
  if (err.message === "Failed to fetch" || err.name === "AuthRetryableFetchError") return NETWORK;
  if (err.code === "42501") return "You do not have access to do this.";
  if (err.code === "23514" && err.message) return err.message;
  if (err.code === "23503") return "This is still in use, so it cannot be removed.";
  if (err.code === "23505") return "This already exists.";
  return "Something went wrong. Try again.";
}
