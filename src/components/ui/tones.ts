/**
 * Surface tones. Text on Aqua Jade and Baby Pink is always Midnight Abyss ink, never white (design.md §2.3).
 * Every foreground and background pair here is proven in src/lib/design/contrast.test.ts.
 */
export type Tone = "jade" | "pink" | "abyss" | "tint" | "outline";

export const TONE_CLASS: Record<Tone, string> = {
  jade: "bg-jade text-abyss",
  pink: "bg-pink text-abyss",
  abyss: "bg-abyss text-ink-on-dark",
  tint: "bg-tint text-ink",
  outline: "border border-hairline bg-pure text-ink",
};

/** Pointer-only lift. Collapses on touch and under reduced motion through the rules in globals.css. */
export const HOVER_LIFT = "hover-spring transition-transform duration-[350ms] ease-crisp hover:scale-[1.04]";
