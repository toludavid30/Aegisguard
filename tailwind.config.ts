import type { Config } from "tailwindcss";

// Every colour, radius and font maps to a CSS variable from globals.css, so the tokens live in one place.
const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        abyss: { DEFAULT: "rgb(var(--abyss-rgb) / <alpha-value>)", deep: "rgb(var(--abyss-deep-rgb) / <alpha-value>)", elevated: "rgb(var(--abyss-elevated-rgb) / <alpha-value>)" },
        jade: { DEFAULT: "rgb(var(--jade-rgb) / <alpha-value>)", dim: "var(--jade-dim)", glow: "var(--jade-glow)" },
        pink: { DEFAULT: "rgb(var(--pink-rgb) / <alpha-value>)", dim: "var(--pink-dim)", glow: "var(--pink-glow)" },
        canvas: "rgb(var(--canvas-rgb) / <alpha-value>)",
        pure: "rgb(var(--pure-rgb) / <alpha-value>)",
        tint: { DEFAULT: "rgb(var(--tint-rgb) / <alpha-value>)", 2: "rgb(var(--tint-2-rgb) / <alpha-value>)" },
        hairline: "rgb(var(--hairline-rgb) / <alpha-value>)",
        ink: {
          DEFAULT: "rgb(var(--abyss-rgb) / <alpha-value>)",
          muted: "rgb(var(--ink-muted-rgb) / <alpha-value>)",
          subtle: "rgb(var(--ink-subtle-rgb) / <alpha-value>)",
          "on-dark": "rgb(var(--canvas-rgb) / <alpha-value>)",
          "on-dark-muted": "var(--ink-on-dark-muted)",
        },
      },
      fontFamily: {
        sans: ["var(--font-onest)", "ui-sans-serif", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
        serif: ["var(--font-serif)", "ui-serif", "serif"],
      },
      borderRadius: {
        pill: "var(--radius-pill)",
        card: "var(--radius-card)",
        "card-sm": "var(--radius-card-sm)",
        control: "var(--radius-control)",
      },
      maxWidth: { shell: "var(--container-shell)" },
      fontSize: {
        eyebrow: ["0.75rem", { lineHeight: "1.2", letterSpacing: "0.05em", fontWeight: "500" }],
        watermark: ["var(--text-watermark)", { lineHeight: "1", letterSpacing: "-0.03em", fontWeight: "700" }],
      },
      backgroundImage: {
        duotone: "var(--grad-duotone)",
        "abyss-sheen": "var(--grad-abyss-sheen)",
        "hero-backdrop": "var(--grad-hero-backdrop)",
        "spectrum-bar": "var(--grad-spectrum-bar)",
      },
      boxShadow: {
        "jade-glow": "0 0 2rem var(--jade-glow)",
        "pink-glow": "0 0 2rem var(--pink-glow)",
      },
      transitionTimingFunction: { curtain: "var(--ease-curtain)", crisp: "var(--ease-crisp)" },
    },
  },
  plugins: [],
};

export default config;
