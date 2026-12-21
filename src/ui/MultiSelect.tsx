import { useEffect, useId, useRef, useState } from "react";
import { Button } from "./Button";

export type MultiOption = { value: string; label: string; /** Used in the button's summary. */ short?: string };

function summary(options: MultiOption[], value: string[], allWord: string): string {
  const names = options.filter((o) => value.includes(o.value)).map((o) => o.short ?? o.label);
  if (!names.length) return "None selected";
  if (names.length === options.length && names.length > 1) return allWord;
  return names.length <= 2 ? names.join(", ") : `${names[0]}, ${names[1]} and ${names.length - 2} more`;
}

/** A button that sums up the choice and opens a list of checkboxes. */
export function MultiSelect({ labelledBy, options, value, onChange, allWord }: {
  /** Id of the visible row label; the button's name is that label and the summary. */
  labelledBy: string;
  options: MultiOption[];
  value: string[];
  onChange: (next: string[]) => void;
  /** Shown when all of two or more options are chosen, for example "Everyone". */
  allWord: string;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    box.current?.querySelector("input")?.focus();
    const outside = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  const toggle = (v: string, on: boolean) =>
    onChange(options.map((o) => o.value).filter((x) => (x === v ? on : value.includes(x))));

  return (
    <div
      className="msel" ref={box}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        setOpen(false);
        button.current?.focus();
      }}
      onBlur={(e) => {
        // Only when the focus goes to something outside; a click on plain text has no target.
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        type="button" className="msel-btn" ref={button} aria-expanded={open} aria-controls={`${id}-list`}
        aria-labelledby={`${labelledBy} ${id}-value`} onClick={() => setOpen((o) => !o)}
      >
        <span id={`${id}-value`}>{summary(options, value, allWord)}</span>
      </button>
      <div className="msel-pop" id={`${id}-list`} hidden={!open}>
        {open && (
          <>
            <div className="msel-tools">
              <Button small className="btn-quiet" onClick={() => onChange(options.map((o) => o.value))}>Select all</Button>
              <Button small className="btn-quiet" onClick={() => onChange([])}>Clear</Button>
            </div>
            <div className="msel-list">
              {options.map((o) => (
                <label className="check" key={o.value}>
                  <input type="checkbox" checked={value.includes(o.value)} onChange={(e) => toggle(o.value, e.target.checked)} /> {o.label}
                </label>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
