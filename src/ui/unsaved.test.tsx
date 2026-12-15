import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, Outlet, RouterProvider, createMemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { ConfirmProvider } from "./ConfirmDialog";
import { UnsavedProvider, useDiscardGuard, useUnsavedChanges } from "./unsaved";

function Layout() {
  return (
    <UnsavedProvider>
      <Outlet />
    </UnsavedProvider>
  );
}

function Form({ dirty }: { dirty: boolean }) {
  useUnsavedChanges(dirty);
  const guard = useDiscardGuard();
  return (
    <>
      <p>Form page</p>
      <Link to="/other">Go other</Link>
      <button onClick={() => guard().then((ok) => (document.title = ok ? "ok" : "stay"))}>Sign out</button>
    </>
  );
}

function mount(dirty: boolean) {
  const router = createMemoryRouter(
    [{ element: <Layout />, children: [{ path: "/", element: <Form dirty={dirty} /> }, { path: "/other", element: <p>Other page</p> }] }],
    { initialEntries: ["/"] },
  );
  render(
    <ConfirmProvider>
      <RouterProvider router={router} />
    </ConfirmProvider>,
  );
}

describe("useUnsavedChanges", () => {
  it("asks before leaving, stays on Cancel", async () => {
    mount(true);
    await userEvent.click(screen.getByRole("link", { name: "Go other" }));
    const dialog = await screen.findByRole("dialog", { name: "Leave without saving?" });
    expect(dialog).toHaveTextContent("Your changes on this page are not saved.");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText("Form page")).toBeInTheDocument();
  });

  it("navigates on Discard and leave", async () => {
    mount(true);
    await userEvent.click(screen.getByRole("link", { name: "Go other" }));
    await userEvent.click(await screen.findByRole("button", { name: "Discard and leave" }));
    expect(await screen.findByText("Other page")).toBeInTheDocument();
  });

  it("navigates without asking when clean", async () => {
    mount(false);
    await userEvent.click(screen.getByRole("link", { name: "Go other" }));
    expect(await screen.findByText("Other page")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("blocks beforeunload only while dirty", () => {
    mount(true);
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
});

describe("useDiscardGuard", () => {
  it("resolves true at once when nothing is dirty", async () => {
    mount(false);
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.title).toBe("ok");
  });

  it("asks when dirty", async () => {
    mount(true);
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("dialog", { name: "Leave without saving?" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(document.title).toBe("stay");
  });
});
