import { BlockBar, ShieldCheck, WarnTriangle } from "@/components/icons";

const ARC_LENGTH = Math.PI * 90;
export const SAFE_THRESHOLD = 60;

function verdict(score: number, failClosed: boolean) {
  if (failClosed) return { label: "Fail-closed", Icon: BlockBar };
  if (score >= 80) return { label: "Strong", Icon: ShieldCheck };
  if (score >= SAFE_THRESHOLD) return { label: "Acceptable", Icon: ShieldCheck };
  return { label: "Below threshold", Icon: WarnTriangle };
}

/**
 * Composite safety score as a radial gauge (design.md §8.1): a jade arc for scores of 60 and above, baby pink below.
 * The number and the verdict word are always printed, so colour is never the only signal.
 */
export function SafetyGauge({ score, failClosed = false }: { score: number; failClosed?: boolean }) {
  const clamped = Math.max(0, Math.min(100, score));
  const safe = clamped >= SAFE_THRESHOLD && !failClosed;
  const { label, Icon } = verdict(clamped, failClosed);
  return (
    <figure className="flex flex-col items-center" data-testid="safety-gauge">
      <svg viewBox="0 0 200 118" role="img" aria-label={`Safety score ${clamped} out of 100, ${label}`} className="w-full max-w-[16rem]">
        <path d="M 10 105 A 90 90 0 0 1 190 105" fill="none" stroke="rgba(246,248,252,0.14)" strokeWidth="14" strokeLinecap="round" />
        <path
          d="M 10 105 A 90 90 0 0 1 190 105"
          fill="none"
          stroke={safe ? "var(--jade)" : "var(--pink)"}
          strokeWidth="14"
          strokeLinecap="round"
          strokeDasharray={`${(ARC_LENGTH * clamped) / 100} ${ARC_LENGTH}`}
        />
        <text x="100" y="86" textAnchor="middle" fill="var(--ink-on-dark)" fontSize="44" fontWeight="600" className="font-mono">
          {clamped}
        </text>
        <text x="100" y="106" textAnchor="middle" fill="var(--ink-on-dark-muted)" fontSize="11" letterSpacing="1.5">
          OUT OF 100
        </text>
      </svg>
      <figcaption
        className={`mt-[0.25rem] inline-flex items-center gap-[0.4rem] rounded-pill px-[0.875rem] py-[0.3rem] text-eyebrow uppercase text-abyss ${safe ? "bg-jade" : "bg-pink"}`}
      >
        <Icon aria-hidden="true" />
        {label}
      </figcaption>
    </figure>
  );
}
