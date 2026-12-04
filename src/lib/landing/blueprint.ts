import { ILLUSTRATIVE_LABEL } from "./content";

/** Deterministic pseudo-random numbers so the blueprint is the same on every render and in tests. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const OPCODES = ["PUSH32 TYPEHASH", "CALLDATALOAD", "KECCAK256", "ECRECOVER", "EQ trustedRelayer", "JUMPI ok", "PUSH2 0x3c", "TIMESTAMP", "GT issuedAt+60", "REVERT AttestationExpired", "SLOAD nonces[user]", "SSTORE nonce+1"];

export interface Blueprint {
  label: string;
  hashes: string[];
  opcodes: string[];
  /** Cohort bar segments as fractions of one bar, jade then pink. These are decorative, not measurements. */
  bars: { jade: number; pink: number }[];
}

/** The decorative content under the X-Ray brush. Everything here is sample data and is labelled as such on the canvas. */
export function buildBlueprint(seed = 2026, rows = 14): Blueprint {
  const random = mulberry32(seed);
  const hex = (length: number) => Array.from({ length }, () => Math.floor(random() * 16).toString(16)).join("");
  return {
    label: ILLUSTRATIVE_LABEL,
    hashes: Array.from({ length: rows }, () => `0x${hex(8)}…${hex(6)}`),
    opcodes: Array.from({ length: rows }, (_, i) => OPCODES[i % OPCODES.length] as string),
    bars: Array.from({ length: 6 }, () => {
      const jade = 0.35 + random() * 0.45;
      return { jade, pink: Math.min(1 - jade, 0.08 + random() * 0.2) };
    }),
  };
}

/** Paints the blueprint onto a 2D context sized `width` by `height` (CSS pixels, already scaled by the caller). */
export function drawBlueprint(ctx: CanvasRenderingContext2D, width: number, height: number, blueprint: Blueprint = buildBlueprint()): void {
  ctx.fillStyle = "#171f44";
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = "rgba(116, 255, 237, 0.10)";
  ctx.lineWidth = 1;
  for (let x = 0; x <= width; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = 0; y <= height; y += 48) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  ctx.font = '12px "JetBrains Mono", ui-monospace, monospace';
  ctx.textBaseline = "top";
  const lineHeight = 22;
  const columns = Math.max(1, Math.floor(width / 360));
  for (let column = 0; column < columns + 1; column++) {
    const x = 24 + column * 340;
    blueprint.hashes.forEach((hash, row) => {
      const y = 64 + row * lineHeight * 2;
      if (y > height - 24) return;
      ctx.fillStyle = "rgba(116, 255, 237, 0.85)";
      ctx.fillText(`EIP712 ${hash}`, x, y);
      ctx.fillStyle = "rgba(246, 248, 252, 0.55)";
      ctx.fillText(blueprint.opcodes[(row + column) % blueprint.opcodes.length] as string, x, y + lineHeight);
    });
  }

  blueprint.bars.forEach((bar, index) => {
    const barWidth = Math.min(280, width * 0.4);
    const x = Math.max(24, width - barWidth - 40);
    const y = 96 + index * 44;
    ctx.fillStyle = "rgba(246, 248, 252, 0.12)";
    ctx.fillRect(x, y, barWidth, 12);
    ctx.fillStyle = "#74ffed";
    ctx.fillRect(x, y, barWidth * bar.jade, 12);
    ctx.fillStyle = "#feb1d1";
    ctx.fillRect(x + barWidth * bar.jade, y, barWidth * bar.pink, 12);
  });

  ctx.fillStyle = "#feb1d1";
  ctx.font = '600 12px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText(`${blueprint.label.toUpperCase()}`, 24, 24);
}
