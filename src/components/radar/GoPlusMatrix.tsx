import { BlockBar, RadarPulse, ShieldCheck } from "@/components/icons";
import { FLAGS } from "@/lib/risk/flags";

type CellState = "pass" | "block" | "nodata" | "unreported";

interface Cell {
  label: string;
  /** Flag bit that, when set, blocks. `null` means CMC reports nothing for this check. */
  bit: number | null;
}

// design.md §8.1: Honeypot, Mintable, Proxy, Sell Tax, Hidden Owner, LP Lock.
export const MATRIX_CELLS: readonly Cell[] = [
  { label: "Honeypot", bit: FLAGS.HONEYPOT },
  { label: "Mintable", bit: FLAGS.MINTABLE },
  { label: "Proxy", bit: FLAGS.PROXY_UPGRADEABLE },
  { label: "Sell Tax", bit: FLAGS.SELL_TAX },
  { label: "Hidden Owner", bit: FLAGS.HIDDEN_OWNER },
  { label: "LP Lock", bit: null },
];

export function cellState(cell: Cell, flags: number, hasCoverage: boolean): CellState {
  if (cell.bit === null) return "unreported";
  if (!hasCoverage) return "nodata";
  return (flags & cell.bit) !== 0 ? "block" : "pass";
}

const VIEW: Record<CellState, { text: string; Icon: typeof ShieldCheck; classes: string; hint?: string }> = {
  pass: { text: "PASS", Icon: ShieldCheck, classes: "bg-jade text-abyss" },
  block: { text: "BLOCK", Icon: BlockBar, classes: "bg-pink text-abyss" },
  nodata: { text: "NO DATA", Icon: BlockBar, classes: "bg-pink text-abyss", hint: "CoinMarketCap has no security scan for this token yet, so it fails closed." },
  unreported: { text: "NOT REPORTED", Icon: RadarPulse, classes: "bg-tint text-ink", hint: "CoinMarketCap's security scan does not report LP lock status." },
};

/** Crisp 2x3 grid of Go+ checks. Each cell prints PASS or BLOCK as text with an icon, never colour alone. */
export function GoPlusMatrix({ flags, hasCoverage }: { flags: number; hasCoverage: boolean }) {
  return (
    <ul className="grid grid-cols-2 gap-[0.5rem] sm:grid-cols-3" aria-label="Go+ security matrix" data-testid="goplus-matrix">
      {MATRIX_CELLS.map((cell) => {
        const state = cellState(cell, flags, hasCoverage);
        const { text, Icon, classes, hint } = VIEW[state];
        return (
          <li key={cell.label} data-state={state} title={hint} className="flex items-center justify-between gap-[0.5rem] rounded-control border border-hairline bg-pure px-[0.875rem] py-[0.625rem]">
            <span className="text-[0.875rem] font-medium text-ink">{cell.label}</span>
            <span className={`inline-flex items-center gap-[0.3rem] rounded-pill px-[0.6rem] py-[0.2rem] text-[0.6875rem] font-semibold tracking-wider ${classes}`}>
              <Icon aria-hidden="true" />
              {text}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
