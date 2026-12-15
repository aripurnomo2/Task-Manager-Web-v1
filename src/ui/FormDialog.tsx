import { useEffect, useId, useRef, type FormEvent, type ReactNode } from "react";
import { Button } from "./Button";

type FormDialogProps = {
  open: boolean;
  title: string;
  submitLabel: string;
  pending?: boolean;
  error?: string;
  onSubmit: () => void;
  onClose: () => void;
  children: ReactNode;
};

export function FormDialog({ open, title, submitLabel, pending, error, onSubmit, onClose, children }: FormDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const titleId = useId();
  const formId = useId();

  useEffect(() => {
    const el = dialog.current;
    if (!el || !open) return;
    // Read before showModal moves focus into the dialog.
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!el.open) el.showModal();
    const fields = form.current?.querySelectorAll<HTMLElement>("input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled])");
    // A field inside a disabled fieldset is disabled too, but has no [disabled] itself.
    Array.from(fields ?? []).find((field) => !field.matches(":disabled"))?.focus();
    return () => {
      if (el.open) el.close();
      if (opener?.isConnected) opener.focus();
    };
  }, [open]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    onSubmit();
  }

  return (
    <dialog
      ref={dialog}
      className="form-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      {open && (
        <>
          <div className="dialog-head">
            <h2 id={titleId}>{title}</h2>
          </div>
          <form ref={form} id={formId} className="dialog-body" noValidate onSubmit={submit}>
            {children}
            {error && <p className="form-error" role="alert">{error}</p>}
          </form>
          <div className="dialog-actions">
            <Button onClick={onClose}>Cancel</Button>
            <Button type="submit" form={formId} variant="primary" pending={pending}>{submitLabel}</Button>
          </div>
        </>
      )}
    </dialog>
  );
}
