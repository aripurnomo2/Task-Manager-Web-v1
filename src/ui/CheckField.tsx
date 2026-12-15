import { useId, type InputHTMLAttributes } from "react";

type CheckFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "aria-describedby" | "aria-labelledby"> & {
  label: string;
  hint?: string;
};

export function CheckField({ label, hint, id, ...input }: CheckFieldProps) {
  const auto = useId();
  const inputId = id ?? auto;
  const hintId = `${inputId}-hint`;
  const labelId = `${inputId}-label`;
  return (
    <label className="check check-field" htmlFor={inputId}>
      <input {...input} id={inputId} type="checkbox" aria-labelledby={labelId} aria-describedby={hint ? hintId : undefined} />
      <span>
        <b id={labelId}>{label}</b>
        {hint && <small id={hintId}>{hint}</small>}
      </span>
    </label>
  );
}
