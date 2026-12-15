import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ToastProvider, useToast } from "./Toast";

function Harness() {
  const toast = useToast();
  return <button onClick={() => toast("Settings saved")}>Save</button>;
}

afterEach(() => vi.useRealTimers());

describe("useToast", () => {
  it("shows the message in a status region and clears it after 4 seconds", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<ToastProvider><Harness /></ToastProvider>);
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("status")).toHaveTextContent("Settings saved");
    act(() => { vi.advanceTimersByTime(4000); });
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });
});
