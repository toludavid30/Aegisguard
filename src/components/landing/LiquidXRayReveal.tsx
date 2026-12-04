"use client";

import { useEffect, useRef } from "react";
import { drawBlueprint } from "@/lib/landing/blueprint";
import { IdleGate } from "@/lib/landing/motion";
import { motionAllowed } from "@/lib/motion/spring";

const BRUSH_RADIUS = 143;
const DECAY = 0.016;

/**
 * The hero's X-Ray layer (design.md §6.2). Moving the pointer paints a soft brush into an offscreen trail that decays
 * every frame; the canvas shows an abyss blueprint only where the trail is. After 120 idle frames the loop stops and
 * both buffers are cleared, so an untouched hero costs nothing. The blueprint is decorative sample content and is
 * labelled as such on the canvas. Skipped entirely under reduced motion.
 */
export default function LiquidXRayReveal() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas || !motionAllowed()) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const blueprint = document.createElement("canvas");
    const trail = document.createElement("canvas");
    const bctx = blueprint.getContext("2d");
    const tctx = trail.getContext("2d");
    if (!bctx || !tctx) return;

    const gate = new IdleGate();
    let width = 0;
    let height = 0;
    let raf = 0;
    let running = false;
    let last: { x: number; y: number } | null = null;

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      for (const c of [canvas, blueprint, trail]) {
        c.width = Math.floor(width * dpr);
        c.height = Math.floor(height * dpr);
      }
      bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawBlueprint(bctx, width, height);
      tctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const stamp = (x: number, y: number) => {
      const gradient = tctx.createRadialGradient(x, y, 0, x, y, BRUSH_RADIUS);
      gradient.addColorStop(0, "rgba(0,0,0,1)");
      gradient.addColorStop(0.55, "rgba(0,0,0,0.82)");
      gradient.addColorStop(1, "rgba(0,0,0,0)");
      tctx.globalCompositeOperation = "source-over";
      tctx.fillStyle = gradient;
      tctx.beginPath();
      tctx.arc(x, y, BRUSH_RADIUS, 0, Math.PI * 2);
      tctx.fill();
    };

    const frame = () => {
      tctx.globalCompositeOperation = "destination-out";
      tctx.fillStyle = `rgba(0,0,0,${DECAY})`;
      tctx.fillRect(0, 0, width, height);

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = "source-over";
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(blueprint, 0, 0);
      ctx.globalCompositeOperation = "destination-in";
      ctx.drawImage(trail, 0, 0);
      ctx.globalCompositeOperation = "source-over";

      if (gate.tick()) {
        raf = requestAnimationFrame(frame);
      } else {
        running = false;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        tctx.setTransform(1, 0, 0, 1, 0, 0);
        tctx.clearRect(0, 0, trail.width, trail.height);
        tctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        last = null;
      }
    };

    const onMove = (event: PointerEvent) => {
      const rect = wrap.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      const from = last ?? { x, y };
      const distance = Math.hypot(x - from.x, y - from.y);
      const steps = Math.max(1, Math.ceil(distance / (BRUSH_RADIUS / 4)));
      for (let i = 1; i <= steps; i++) stamp(from.x + ((x - from.x) * i) / steps, from.y + ((y - from.y) * i) / steps);
      last = { x, y };
      gate.activity();
      if (!running) {
        running = true;
        raf = requestAnimationFrame(frame);
      }
    };
    const onLeave = () => {
      last = null;
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(wrap);
    wrap.addEventListener("pointermove", onMove);
    wrap.addEventListener("pointerleave", onLeave);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      wrap.removeEventListener("pointermove", onMove);
      wrap.removeEventListener("pointerleave", onLeave);
      // Free the offscreen buffers.
      blueprint.width = blueprint.height = trail.width = trail.height = 0;
    };
  }, []);

  return (
    <div ref={wrapRef} className="absolute inset-0 z-0 touch-pan-y" aria-hidden="true" data-testid="xray-layer">
      <canvas ref={canvasRef} className="h-full w-full" />
    </div>
  );
}
