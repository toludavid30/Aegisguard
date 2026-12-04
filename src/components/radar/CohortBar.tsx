import type { CohortView } from "@/lib/radar/schema";
import { fmtPct } from "@/lib/format";

interface Segment {
  key: keyof Omit<CohortView, "implausible">;
  label: string;
  color: string;
  /** Diagonal stripes mark the one cohort that is not a person, so it is distinguishable without colour. */
  striped?: boolean;
}

// Colours per design.md §8.1, plus a striped "Contracts and LPs" segment so contract-held supply is never hidden.
export const COHORT_SEGMENTS: readonly Segment[] = [
  { key: "smartMoney", label: "Smart Money", color: "#74FFED" },
  { key: "whales", label: "Whales", color: "#5C668A" },
  { key: "contracts", label: "Contracts & LPs", color: "#9AA3C7", striped: true },
  { key: "retail", label: "Retail & other", color: "#DCE1EE" },
  { key: "snipers", label: "Snipers", color: "#FEB1D1" },
  { key: "dev", label: "Dev", color: "#FF7EB3" },
];

const STRIPES = "repeating-linear-gradient(45deg, rgba(23,31,68,0.45) 0 2px, transparent 2px 6px)";

/** Stacked horizontal distribution. Every segment has a text label and a percentage in the legend. */
export function CohortBar({ cohorts }: { cohorts: CohortView }) {
  const rows = COHORT_SEGMENTS.map((segment) => ({ ...segment, value: Math.max(0, cohorts[segment.key]) }));
  const total = rows.reduce((sum, row) => sum + row.value, 0) || 1;
  const summary = rows.map((row) => `${row.label} ${fmtPct(row.value)}`).join(", ");
  return (
    <div data-testid="cohort-bar">
      <div role="img" aria-label={`Holder distribution: ${summary}`} className="flex h-[1.25rem] w-full overflow-hidden rounded-pill border border-hairline">
        {rows.map((row) =>
          row.value > 0 ? (
            <span
              key={row.key}
              title={`${row.label} ${fmtPct(row.value)}`}
              style={{
                width: `${(row.value / total) * 100}%`,
                backgroundColor: row.color,
                ...(row.striped ? { backgroundImage: STRIPES } : {}),
              }}
            />
          ) : null,
        )}
      </div>
      <ul className="mt-[0.75rem] grid grid-cols-2 gap-x-[1rem] gap-y-[0.375rem] text-[0.8125rem] sm:grid-cols-3">
        {rows.map((row) => (
          <li key={row.key} className="flex items-center gap-[0.5rem]" data-testid={`cohort-${row.key}`}>
            <span
              aria-hidden="true"
              className="inline-block h-[0.75rem] w-[0.75rem] shrink-0 rounded-full border border-hairline"
              style={{ backgroundColor: row.color, ...(row.striped ? { backgroundImage: STRIPES } : {}) }}
            />
            <span className="text-ink-muted">{row.label}</span>
            <span className="ml-auto font-mono tabular text-ink">{fmtPct(row.value)}</span>
          </li>
        ))}
      </ul>
      {cohorts.implausible ? (
        <p className="mt-[0.5rem] text-[0.75rem] text-ink-muted">
          CMC holder percentages for this token do not add up, so the bar is normalised and the score fails closed.
        </p>
      ) : null}
    </div>
  );
}
