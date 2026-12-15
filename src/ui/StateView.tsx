import { Button } from "./Button";

export function StateView({ state, message, onRetry }: {
  state: "loading" | "empty" | "error";
  message?: string;
  onRetry?: () => void;
}) {
  if (state === "loading") {
    return (
      <div className="state" role="status" aria-live="polite">
        <p>{message ?? "Loading..."}</p>
        <div className="loading-rows" aria-hidden="true"><span /><span /><span /></div>
      </div>
    );
  }
  if (state === "empty") {
    return (
      <div className="state">
        <p>{message ?? "Nothing here yet."}</p>
      </div>
    );
  }
  return (
    <div className="state error" role="alert">
      <h2>Something went wrong</h2>
      <p>{message ?? "This could not be loaded."}</p>
      {onRetry && <Button onClick={onRetry}>Try again</Button>}
    </div>
  );
}
