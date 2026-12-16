import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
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
    expect(screen.queryByRole("button", { name: /^Back/ })).not.toBeInTheDocument();
  });

  it("shows a Back button before the crumbs, and a title with markup", async () => {
    const onClick = vi.fn();
    render(
      <MemoryRouter>
        <PageHeader
          crumbs={[{ label: "Team", to: "/t/1" }, { label: "QA tasks", to: "/t/1/qa" }, { label: "BILL-2145" }]}
          title={<><span className="h-code">BILL-2145</span> Invoice rounding</>}
          back={{ label: "QA tasks", onClick }}
        />
      </MemoryRouter>,
    );
    const back = screen.getByRole("button", { name: "Back to QA tasks" });
    expect(back).toHaveTextContent(/^Back to QA tasks$/);
    expect(back.compareDocumentPosition(screen.getByRole("navigation", { name: "Breadcrumb" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "BILL-2145 Invoice rounding" })).toBeInTheDocument();
    await userEvent.click(back);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
