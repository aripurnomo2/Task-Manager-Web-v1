import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { FormDialog } from "./FormDialog";
import { CheckField } from "./CheckField";

function Harness({ pending = false, error, onSubmit }: { pending?: boolean; error?: string; onSubmit: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      <FormDialog open={open} title="Edit sprint" submitLabel="Save" pending={pending} error={error} onSubmit={onSubmit} onClose={() => setOpen(false)}>
        <label>
          Name
          <input name="name" />
        </label>
      </FormDialog>
    </>
  );
}

async function open() {
  await userEvent.click(screen.getByRole("button", { name: "Open" }));
}

describe("FormDialog", () => {
  it("opens with the title and focuses the first field", async () => {
    render(<Harness onSubmit={vi.fn()} />);
    await open();
    expect(screen.getByRole("dialog", { name: "Edit sprint" })).toBeInTheDocument();
    expect(screen.getByLabelText("Name")).toHaveFocus();
  });

  it("skips disabled fields when focusing", async () => {
    render(
      <FormDialog open title="T" submitLabel="Save" onSubmit={vi.fn()} onClose={vi.fn()}>
        <fieldset disabled>
          <input aria-label="Locked" />
        </fieldset>
        <input aria-label="Open field" />
      </FormDialog>,
    );
    expect(screen.getByLabelText("Open field")).toHaveFocus();
  });

  it("closes on Escape and returns focus to the opener", async () => {
    render(<Harness onSubmit={vi.fn()} />);
    await open();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open" })).toHaveFocus();
  });

  it("closes on Cancel and returns focus to the opener", async () => {
    render(<Harness onSubmit={vi.fn()} />);
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open" })).toHaveFocus();
  });

  it("submits from the button and from Enter", async () => {
    const onSubmit = vi.fn();
    render(<Harness onSubmit={onSubmit} />);
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    await userEvent.keyboard("{Enter}");
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it("ignores submit while pending", async () => {
    const onSubmit = vi.fn();
    render(<Harness pending onSubmit={onSubmit} />);
    await open();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    await userEvent.keyboard("{Enter}");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("announces an error", async () => {
    render(<Harness error="Name is taken." onSubmit={vi.fn()} />);
    await open();
    expect(screen.getByRole("alert")).toHaveTextContent("Name is taken.");
    expect(screen.getByRole("alert")).toHaveClass("form-error");
    // The confirm dialog rule `dialog.confirm .dialog-body p` would turn the error grey.
    expect(screen.getByRole("dialog")).not.toHaveClass("confirm");
  });
});

describe("FormDialog options", () => {
  it("is narrow by default and wide on request", () => {
    const { rerender } = render(<FormDialog open title="T" submitLabel="Save" onSubmit={vi.fn()} onClose={vi.fn()}><input aria-label="A" /></FormDialog>);
    expect(screen.getByRole("dialog")).toHaveClass("form-dialog");
    expect(screen.getByRole("dialog")).not.toHaveClass("form-dialog-wide");
    expect(screen.queryByRole("button", { name: "Close" })).not.toBeInTheDocument();
    rerender(<FormDialog open wide title="T" submitLabel="Save" onSubmit={vi.fn()} onClose={vi.fn()}><input aria-label="A" /></FormDialog>);
    expect(screen.getByRole("dialog")).toHaveClass("form-dialog", "form-dialog-wide");
  });

  it("shows the secondary actions beside Cancel and a Close button in the head", async () => {
    const onClose = vi.fn();
    render(
      <FormDialog open headClose secondary={<button type="button">Delete it</button>} title="T" submitLabel="Save" onSubmit={vi.fn()} onClose={onClose}>
        <input aria-label="A" />
      </FormDialog>,
    );
    expect(screen.getByRole("button", { name: "Delete it" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("CheckField", () => {
  it("labels the checkbox and links the hint", () => {
    render(<CheckField label="Admin" hint="Manages people" defaultChecked />);
    const box = screen.getByRole("checkbox", { name: "Admin" });
    expect(box).toBeChecked();
    expect(box).toHaveAccessibleDescription("Manages people");
  });
});
