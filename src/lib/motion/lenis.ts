import type Lenis from "lenis";

let instance: Lenis | null = null;

/** The Lenis provider registers its instance here so any component can scroll without prop drilling. */
export function setLenis(next: Lenis | null): void {
  instance = next;
}

/** Smooth-scrolls to a section id (or `top`). Falls back to native scrolling when Lenis is off. */
export function scrollToSection(id: string): void {
  if (typeof document === "undefined") return;
  if (id === "top") {
    if (instance) instance.scrollTo(0, { duration: 1.1 });
    else window.scrollTo({ top: 0 });
    return;
  }
  const el = document.getElementById(id);
  if (!el) return;
  if (instance) instance.scrollTo(el, { offset: -24, duration: 1.0 });
  else el.scrollIntoView();
}
