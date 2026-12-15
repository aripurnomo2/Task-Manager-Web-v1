import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ConfirmProvider, useConfirm } from "./ConfirmDialog";

function Harness({ onResult }: { onResult: (value: boolean) => void }) {
  const confirm = useConfirm();
  return (
    <button onClick={() => confirm({ title: "Remove Sam?", body: "They lose access.", confirmLabel: "Remove" }).then(onResult)}>
      Open
    </button>
  );
}

function setup() {
  const results: boolean[] = [];
  render(
    <ConfirmProvider>
      <Harness onResult={(v) => results.push(v)} />
    </ConfirmProvider>,
  );
  return results;
}

describe("useConfirm", () => {
  it("opens with the title and body and focuses Cancel", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(screen.getByRole("dialog", { name: "Remove Sam?" })).toBeInTheDocument();
    expect(screen.getByText("They lose access.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  });

  it("resolves true on the confirm button", async () => {
    const results = setup();
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(results).toEqual([true]);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("resolves false on Cancel", async () => {
    const results = setup();
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(results).toEqual([false]);
  });

  it("resolves false on Escape", async () => {
    const results = setup();
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    await userEvent.keyboard("{Escape}");
    expect(results).toEqual([false]);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("returns focus to the element that opened it, however it closes", async () => {
    setup();
    for (const close of ["Cancel", "Remove"]) {
      const opener = screen.getByRole("button", { name: "Open" });
      await userEvent.click(opener);
      await userEvent.click(screen.getByRole("button", { name: close }));
      expect(opener).toHaveFocus();
    }
    const opener = screen.getByRole("button", { name: "Open" });
    await userEvent.click(opener);
    await userEvent.keyboard("{Escape}");
    expect(opener).toHaveFocus();
  });
});
