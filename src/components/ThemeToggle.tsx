import { Moon, Sun } from "lucide-react";
import { toggleTheme, useTheme } from "../lib/theme";

/** Switches between the dark and the light look; the icon shows where it leads. */
export function ThemeToggle({ className, withLabel = false }: { className?: string; withLabel?: boolean }) {
  const light = useTheme() === "light";
  const label = light ? "Tünd rejim" : "Açıq rejim";
  const Icon = light ? Moon : Sun;
  return (
    <button type="button" className={className} onClick={toggleTheme} aria-label={label} title={withLabel ? undefined : label}>
      <Icon size={withLabel ? 18 : 19} strokeWidth={1.7} aria-hidden="true" />
      {withLabel && label}
    </button>
  );
}
