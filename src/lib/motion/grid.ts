/** Damped proportional scaling above the 1920px design width (design.md §3.2). */
export const FONT_BASE = 16;
export const BASE_WIDTH = 1920;
export const GRID_COEF = 0.6666;

/** Root font size in px for a viewport width, or `null` when the CSS media queries should rule. */
export function computeRootFontSize(viewportWidth: number): number | null {
  const widthReduction = ((BASE_WIDTH - viewportWidth) / BASE_WIDTH) * 100;
  const size = FONT_BASE - (FONT_BASE * (widthReduction * GRID_COEF)) / 100;
  return size > FONT_BASE ? size : null;
}

/** Applies the grid to `root` and returns an unsubscribe. Meant to run in a client effect. */
export function applyAdaptiveGrid(root: HTMLElement, win: Window): () => void {
  const apply = () => {
    const size = computeRootFontSize(win.innerWidth);
    if (size === null) root.style.removeProperty("font-size");
    else root.style.fontSize = `${size}px`;
  };
  apply();
  win.addEventListener("resize", apply, { passive: true });
  return () => {
    win.removeEventListener("resize", apply);
    root.style.removeProperty("font-size");
  };
}
