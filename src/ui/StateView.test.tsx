import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { StateView } from "./StateView";

describe("StateView", () => {
  it("announces loading", () => {
    render(<StateView state="loading" />);
    expect(screen.getByRole("status")).toHaveTextContent(/loading/i);
  });

  it("shows an empty message", () => {
    render(<StateView state="empty" message="No tasks yet." />);
    expect(screen.getByText("No tasks yet.")).toBeInTheDocument();
  });

  it("offers Try again on error only when onRetry is given", async () => {
    const onRetry = vi.fn();
    const { rerender } = render(<StateView state="error" message="Could not load." onRetry={onRetry} />);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledOnce();
    rerender(<StateView state="error" message="Could not load." />);
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });
});
