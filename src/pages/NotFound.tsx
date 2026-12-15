import { Link } from "react-router";
import { useDocumentTitle } from "../ui/useDocumentTitle";
import { Wordmark } from "../ui/Wordmark";

export function NotFound() {
  useDocumentTitle("Page not found - QA Task Manager");
  return (
    <main className="auth" id="main" tabIndex={-1}>
      <div className="auth-box">
        <Wordmark first="QA" rest="Task Manager" />
        <h1>Page not found</h1>
        <p>This address does not lead anywhere. Check the link, or go back to the start.</p>
        <div className="auth-foot"><Link className="link-btn" to="/">Go to the start</Link></div>
      </div>
    </main>
  );
}
