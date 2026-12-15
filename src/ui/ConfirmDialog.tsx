import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "./Button";

export type ConfirmOptions = { title: string; body?: string; confirmLabel: string; destructive?: boolean };
type Confirm = (options: ConfirmOptions) => Promise<boolean>;
type Pending = ConfirmOptions & { resolve: (value: boolean) => void };

const ConfirmContext = createContext<Confirm | null>(null);

export function useConfirm(): Confirm {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error("useConfirm needs a ConfirmProvider.");
  return confirm;
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const current = useRef<Pending | null>(null);

  const settle = useCallback((value: boolean) => {
    const open = current.current;
    if (!open) return;
    current.current = null;
    setPending(null);
    open.resolve(value);
  }, []);

  const confirm = useCallback<Confirm>(
    (options) =>
      new Promise<boolean>((resolve) => {
        current.current?.resolve(false);
        const next = { ...options, resolve };
        current.current = next;
        setPending(next);
      }),
    [],
  );

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {pending && <ConfirmDialog options={pending} onSettle={settle} />}
    </ConfirmContext.Provider>
  );
}

function ConfirmDialog({ options, onSettle }: { options: ConfirmOptions; onSettle: (value: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    // Read before showModal moves focus into the dialog.
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!el.open) el.showModal();
    cancel.current?.focus();
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      className="confirm"
      aria-labelledby="confirm-title"
      onCancel={(event) => {
        event.preventDefault();
        onSettle(false);
      }}
    >
      <div className="dialog-head">
        <h2 id="confirm-title">{options.title}</h2>
      </div>
      {options.body && (
        <div className="dialog-body">
          <p>{options.body}</p>
        </div>
      )}
      <div className="dialog-actions">
        <Button ref={cancel} onClick={() => onSettle(false)}>Cancel</Button>
        <Button variant={options.destructive ? "danger" : "blue"} onClick={() => onSettle(true)}>
          {options.confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}
