import { useId, useState, type InputHTMLAttributes } from "react";

type FieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "aria-describedby"> & {
  label: string;
  error?: string;
  hint?: string;
  /** Marks the field invalid when the message is shown elsewhere. */
  invalid?: boolean;
  /** Id of that message, so the invalid field is described by it. */
  alertId?: string;
};

export function TextField({ label, error, hint, invalid, alertId, id, className, ...input }: FieldProps) {
  const auto = useId();
  const inputId = id ?? auto;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const describedBy = [hint ? hintId : "", error ? errorId : "", invalid && alertId ? alertId : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div className={`field${className ? ` ${className}` : ""}`}>
      <label htmlFor={inputId}>{label}</label>
      <input {...input} id={inputId} aria-invalid={error || invalid ? true : undefined} aria-describedby={describedBy} />
      {hint && <span className="hint" id={hintId}>{hint}</span>}
      {error && <span className="field-error" id={errorId}>{error}</span>}
    </div>
  );
}

export function PasswordField(props: Omit<FieldProps, "type">) {
  const [shown, setShown] = useState(false);
  return (
    <>
      <TextField {...props} type={shown ? "text" : "password"} />
      <button type="button" className="link-btn pw-toggle" aria-pressed={shown} onClick={() => setShown((v) => !v)}>
        {shown ? "Hide password" : "Show password"}
      </button>
    </>
  );
}
