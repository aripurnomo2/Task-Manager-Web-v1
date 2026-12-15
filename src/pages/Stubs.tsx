import { useParams } from "react-router";

// Placeholders until the team pages are built (the team shell in Task 6).
export function TeamStub() {
  const { teamId } = useParams();
  return <main id="main" tabIndex={-1}><h1>Team {teamId}</h1></main>;
}
