import type { ComponentProps } from "react";

type Variant = "primary" | "blue" | "plain" | "danger" | "danger-outline";

const VARIANT_CLASS: Record<Variant, string> = {
  primary: "btn-primary",
  blue: "btn-blue",
  plain: "",
  danger: "btn-danger-solid",
  "danger-outline": "btn-danger",
};

export type ButtonProps = ComponentProps<"button"> & {
  variant?: Variant;
  small?: boolean;
  pending?: boolean;
};

export function Button({ variant = "plain", small, pending, disabled, className, type = "button", ...rest }: ButtonProps) {
  const classes = ["btn", VARIANT_CLASS[variant], small ? "btn-small" : "", className ?? ""].filter(Boolean).join(" ");
  return <button {...rest} type={type} className={classes} disabled={disabled || pending} aria-busy={pending || undefined} />;
}
