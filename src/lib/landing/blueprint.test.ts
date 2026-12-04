import { describe, expect, it } from "vitest";
import { buildBlueprint, drawBlueprint, mulberry32 } from "./blueprint";
import { ILLUSTRATIVE_LABEL } from "./content";

function fakeContext() {
  const texts: string[] = [];
  const noop = () => undefined;
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (target, prop: string) => {
      if (prop === "fillText") return (text: string) => void texts.push(text);
      return prop in target ? target[prop] : noop;
    },
    set: (target, prop: string, value) => {
      target[prop] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, texts };
}

describe("X-Ray blueprint", () => {
  it("is deterministic for a seed, so it never changes between renders", () => {
    expect(buildBlueprint(7)).toEqual(buildBlueprint(7));
    expect(buildBlueprint(7).hashes).not.toEqual(buildBlueprint(8).hashes);
    const a = mulberry32(1);
    const b = mulberry32(1);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it("always labels the canvas as illustrative, never as live data", () => {
    const { ctx, texts } = fakeContext();
    drawBlueprint(ctx, 1280, 720);
    expect(texts).toContain(ILLUSTRATIVE_LABEL.toUpperCase());
    expect(texts.some((t) => t.startsWith("EIP712 0x"))).toBe(true);
    expect(texts.join(" ").toLowerCase()).not.toMatch(/\blive\b(?! data)/);
  });

  it("keeps bar segments within one bar", () => {
    for (const bar of buildBlueprint().bars) expect(bar.jade + bar.pink).toBeLessThanOrEqual(1);
  });
});
