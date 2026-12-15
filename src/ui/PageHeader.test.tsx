import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { PageHeader } from "./PageHeader";

describe("PageHeader", () => {
  it("renders breadcrumbs, title, description and actions", () => {
    render(
      <MemoryRouter>
        <PageHeader crumbs={[{ label: "Team", to: "/t/1" }, { label: "Settings" }]} title="Settings" description="Your account.">
          <button>Action</button>
        </PageHeader>
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Team" })).toHaveAttribute("href", "/t/1");
    expect(screen.getByText("Settings", { selector: "[aria-current]" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
    expect(screen.getByText("Your account.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Action" })).toBeInTheDocument();
  });
});
