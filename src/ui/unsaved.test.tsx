import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { Link, Outlet, RouterProvider, createMemoryRouter, useNavigate } from "react-router";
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

function Form({ dirty, copy }: { dirty: boolean; copy?: Parameters<typeof useDiscardGuard>[0] }) {
  useUnsavedChanges(dirty);
  const guard = useDiscardGuard(copy);
  return (
    <>
      <p>Form page</p>
      <Link to="/other">Go other</Link>
      <button onClick={() => guard().then((ok) => (document.title = ok ? "ok" : "stay"))}>Sign out</button>
    </>
  );
}

function mount(dirty: boolean, copy?: Parameters<typeof useDiscardGuard>[0]) {
  const router = createMemoryRouter(
    [{ element: <Layout />, children: [{ path: "/", element: <Form dirty={dirty} copy={copy} /> }, { path: "/other", element: <p>Other page</p> }] }],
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
  it("asks with custom copy when given", async () => {
    mount(true, { title: "Discard unsaved changes?", body: "You have 2 unsaved changes. They will be lost.", confirmLabel: "Discard changes" });
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("dialog", { name: "Discard unsaved changes?" })).toHaveTextContent("You have 2 unsaved changes. They will be lost.");
    expect(screen.getByRole("button", { name: "Discard changes" })).toBeInTheDocument();
  });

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

function SaveThenLeave() {
  const navigate = useNavigate();
  const markClean = useUnsavedChanges(true);
  return <button onClick={() => { markClean(); void navigate("/other"); }}>Save</button>;
}

function Two() {
  useUnsavedChanges(true);
  const markClean = useUnsavedChanges(true);
  return <button onClick={() => { markClean(); }}>Clean one</button>;
}

function Toggle() {
  const [show, setShow] = useState(true);
  return (
    <>
      <Link to="/other">Go other</Link>
      <button onClick={() => setShow(false)}>Remove form</button>
      {show && <Form dirty />}
    </>
  );
}

function mountPage(element: React.ReactNode) {
  const router = createMemoryRouter(
    [{ element: <Layout />, children: [{ path: "/", element }, { path: "/other", element: <p>Other page</p> }] }],
    { initialEntries: ["/"] },
  );
  render(<ConfirmProvider><RouterProvider router={router} /></ConfirmProvider>);
}

describe("markClean", () => {
  it("lets a handler clear the guard and navigate in the same tick", async () => {
    mountPage(<SaveThenLeave />);
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Other page")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("stops blocking once a dirty component unmounts", async () => {
    mountPage(<Toggle />);
    await userEvent.click(screen.getByRole("button", { name: "Remove form" }));
    await userEvent.click(screen.getByRole("link", { name: "Go other" }));
    expect(await screen.findByText("Other page")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("still blocks while another hook is dirty", async () => {
    mountPage(<><Two /><Link to="/other">Go other</Link></>);
    await userEvent.click(screen.getByRole("button", { name: "Clean one" }));
    await userEvent.click(screen.getByRole("link", { name: "Go other" }));
    expect(await screen.findByRole("dialog", { name: "Leave without saving?" })).toBeInTheDocument();
  });
});
