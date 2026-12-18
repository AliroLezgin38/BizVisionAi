import type { CSSProperties } from "react";

export const REGISTER = "/login?mode=register";

/** Start delay of an entrance animation. */
export const delay = (value: string) => ({ "--d": value }) as CSSProperties;
