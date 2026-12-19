import type { Config } from "tailwindcss";

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: { sans: ["Inter", "system-ui", "sans-serif"] },
      colors: {
        canvas: "#000000",
        card: "#0c0c0c",
        surface: "#171717",
        line: { DEFAULT: "#262626", strong: "#3d3d3d" },
        ink: "#F4F4F4",
        muted: "#A3A3A3",
        brand: "#4361EE",
        accent: { DEFAULT: "#9DB0FF", soft: "#12172B", line: "#2C3766" },
        ai: { DEFAULT: "#120F1C", text: "#B9A6FF", line: "#2E2747" },
        ok: { DEFAULT: "#5FDDA4", soft: "#0B1F17", line: "#1B4433" },
        warn: { DEFAULT: "#F3C363", soft: "#221907", line: "#4B3912" },
        bad: { DEFAULT: "#FF8E85", soft: "#290F0D", line: "#5A2520" },
      },
    },
  },
  plugins: [],
} satisfies Config;
