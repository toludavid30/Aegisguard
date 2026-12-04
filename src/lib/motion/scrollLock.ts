/**
 * One deterministic scroll lock shared by the preloader, nav menu, modals and the inspector drawer (design.md §4.1).
 * Locks are owned: the page scrolls again only when every owner has released, so closing one overlay on top of
 * another never unlocks the page underneath.
 */
export interface LockTarget {
  style: Pick<CSSStyleDeclaration, "setProperty" | "removeProperty">;
}

export interface Scroller {
  start(): void;
  stop(): void;
}

const owners = new Set<string>();
let scroller: Scroller | null = null;

function root(): LockTarget | null {
  return typeof document === "undefined" ? null : document.documentElement;
}

/** Called by the Lenis provider so locks also pause smooth scrolling. */
export function registerScroller(next: Scroller | null): void {
  scroller = next;
  if (next && owners.size > 0) next.stop();
}

export function stopScroll(owner = "global"): void {
  owners.add(owner);
  scroller?.stop();
  const el = root();
  if (!el) return;
  el.style.setProperty("position", "relative");
  el.style.setProperty("overflow", "hidden");
  el.style.setProperty("height", "100%");
}

export function startScroll(owner = "global"): void {
  owners.delete(owner);
  if (owners.size > 0) return;
  const el = root();
  if (el) {
    el.style.removeProperty("position");
    el.style.removeProperty("overflow");
    el.style.removeProperty("height");
  }
  scroller?.start();
}

export function isScrollLocked(): boolean {
  return owners.size > 0;
}

/** Test helper: forget every owner without touching the DOM. */
export function resetScrollLock(): void {
  owners.clear();
}
