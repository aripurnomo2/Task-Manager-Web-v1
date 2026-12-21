import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { MultiSelect, type MultiOption } from "./MultiSelect";

const OPTIONS: MultiOption[] = [
  { value: "a", label: "Ayu Test (you)", short: "Ayu Test" }, { value: "b", label: "Budi Test" },
  { value: "c", label: "Citra Test" }, { value: "d", label: "Dina Test" }, { value: "e", label: "Eka Test" },
];

function mount(start: string[], options = OPTIONS) {
  const changed = vi.fn();
  function Host() {
    const [value, setValue] = useState(start);
    return (
      <>
        <span id="people">People</span>
        <MultiSelect labelledBy="people" options={options} value={value} allWord="Everyone" onChange={(v) => { changed(v); setValue(v); }} />
        <button type="button">After</button>
      </>
    );
  }
  render(<Host />);
  return changed;
}
const button = () => screen.getByRole("button", { name: /^People/ });

describe("MultiSelect", () => {
  it.each<[string, string[], string]>([
    ["nothing", [], "None selected"], ["everything", ["a", "b", "c", "d", "e"], "Everyone"], ["one, by its short name", ["a"], "Ayu Test"],
    ["two", ["b", "a"], "Ayu Test, Budi Test"], ["more than two", ["a", "b", "c", "d"], "Ayu Test, Budi Test and 2 more"],
  ])("sums up the choice: %s", (_, value, text) => {
    mount(value);
    expect(button()).toHaveAccessibleName(`People ${text}`);
  });
  it("names the only option instead of the word for all", () => {
    mount(["b"], [OPTIONS[1]]);
    expect(button()).toHaveAccessibleName("People Budi Test");
  });

  it("opens a list and moves the focus to it", async () => {
    mount(["b"]);
    expect(button()).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    await userEvent.click(button());
    expect(button()).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById(button().getAttribute("aria-controls")!)).toContainElement(screen.getByRole("checkbox", { name: "Ayu Test (you)" }));
    expect(screen.getByRole("checkbox", { name: "Ayu Test (you)" })).toHaveFocus();
    expect(screen.getByRole("checkbox", { name: "Budi Test" })).toBeChecked();
  });

  it("reports the choice in the order of the list, all of it, or nothing", async () => {
    const changed = mount(["c"]);
    await userEvent.click(button());
    await userEvent.click(screen.getByRole("checkbox", { name: "Ayu Test (you)" }));
    expect(changed).toHaveBeenLastCalledWith(["a", "c"]);
    await userEvent.click(screen.getByRole("checkbox", { name: "Citra Test" }));
    expect(changed).toHaveBeenLastCalledWith(["a"]);
    await userEvent.click(screen.getByRole("button", { name: "Select all" }));
    expect(changed).toHaveBeenLastCalledWith(["a", "b", "c", "d", "e"]);
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(changed).toHaveBeenLastCalledWith([]);
  });

  it("closes with Escape and gives the focus back", async () => {
    mount([]);
    await userEvent.click(button());
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(button()).toHaveFocus();
  });
  it("closes on a click outside", async () => {
    mount([]);
    await userEvent.click(button());
    await userEvent.click(document.body);
    expect(button()).toHaveAttribute("aria-expanded", "false");
  });
  it("closes when Tab leaves the list, and lets the focus go on", async () => {
    mount([], OPTIONS.slice(0, 2));
    await userEvent.click(button());
    await userEvent.tab();
    expect(button()).toHaveAttribute("aria-expanded", "true");
    await userEvent.tab();
    expect(button()).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("button", { name: "After" })).toHaveFocus();
  });
});
