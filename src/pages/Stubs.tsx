import { useParams } from "react-router";

// Placeholders until the team pages are built (Choose a team in Task 5, the team shell in Task 6).
export function TeamsStub() {
  return <main className="auth" id="main" tabIndex={-1}><div className="auth-box"><h1>Choose a team</h1></div></main>;
}

export function TeamStub() {
  const { teamId } = useParams();
  return <main id="main" tabIndex={-1}><h1>Team {teamId}</h1></main>;
}
