import type { ButtonHTMLAttributes } from "react";
import { ArrowRight } from "lucide-react";
import { cx } from "../../lib/utils";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary"; arrow?: boolean };

export function Button({ variant = "primary", arrow, children, className, ...rest }: Props) {
  return (
    <button
      {...rest}
      className={cx(
        "inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-60",
        variant === "primary" ? "metal" : "glass",
        className
      )}
    >
      {children}
      {arrow && <ArrowRight size={16} />}
    </button>
  );
}
