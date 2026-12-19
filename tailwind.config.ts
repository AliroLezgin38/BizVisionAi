import type { Config } from "tailwindcss";

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: { sans: ["Inter", "system-ui", "sans-serif"] },
      // Values for the dark and the light look are in src/index.css.
      colors: {
        canvas: "var(--canvas)",
        card: "var(--card)",
        surface: "var(--surface)",
        bar: "var(--bar)",
        hover: "var(--hover)",
        line: { DEFAULT: "var(--line)", strong: "var(--line-strong)" },
        ink: "var(--ink)",
        soft: "var(--soft)",
        muted: "var(--muted)",
        brand: "#4361EE",
        accent: { DEFAULT: "var(--accent)", soft: "var(--accent-soft)", line: "var(--accent-line)" },
        ai: { DEFAULT: "var(--ai)", text: "var(--ai-text)", line: "var(--ai-line)" },
        ok: { DEFAULT: "var(--ok)", soft: "var(--ok-soft)", line: "var(--ok-line)" },
        warn: { DEFAULT: "var(--warn)", soft: "var(--warn-soft)", line: "var(--warn-line)" },
        bad: { DEFAULT: "var(--bad)", soft: "var(--bad-soft)", line: "var(--bad-line)" },
      },
    },
  },
  plugins: [],
} satisfies Config;
