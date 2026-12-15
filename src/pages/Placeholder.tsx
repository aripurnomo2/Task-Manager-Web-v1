import { useTeam } from "../team/TeamContext";
import { PageHeader } from "../ui/PageHeader";
import { useDocumentTitle } from "../ui/useDocumentTitle";

/** Stands in for a team page that is not built yet. */
export function Placeholder({ title }: { title: string }) {
  const { team } = useTeam();
  useDocumentTitle(`${title} - ${team.name} - QA Task Manager`);
  return (
    <PageHeader
      crumbs={[{ label: team.name, to: `/t/${team.id}` }, { label: title }]}
      title={title}
      description="This page is not built yet."
    />
  );
}
