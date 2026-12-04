import { cn } from "@/lib/cn";
import { BlockBar, RadarPulse, ShieldCheck, WarnTriangle } from "@/components/icons";
import { TONE_CLASS, type Tone } from "./tones";

/**
 * Status always carries colour, an icon and a text label, so it never relies on colour alone
 * (rules.md §6.4). `label` overrides the default wording, for example to show a regime name.
 */
export type Status = "verified" | "pass" | "normal" | "elevated" | "warning" | "blocked" | "halt" | "pending";

const CONFIG: Record<Status, { tone: Tone; Icon: typeof ShieldCheck; label: string }> = {
  verified: { tone: "jade", Icon: ShieldCheck, label: "Verified" },
  pass: { tone: "jade", Icon: ShieldCheck, label: "Pass" },
  normal: { tone: "jade", Icon: ShieldCheck, label: "Normal" },
  elevated: { tone: "pink", Icon: WarnTriangle, label: "Elevated" },
  warning: { tone: "pink", Icon: WarnTriangle, label: "Warning" },
  blocked: { tone: "pink", Icon: BlockBar, label: "Blocked" },
  halt: { tone: "pink", Icon: BlockBar, label: "Cascade halt" },
  pending: { tone: "tint", Icon: RadarPulse, label: "Checking" },
};

export interface StatusPillProps {
  status: Status;
  label?: string;
  className?: string;
}

export function StatusPill({ status, label, className }: StatusPillProps) {
  const { tone, Icon, label: fallback } = CONFIG[status];
  return (
    <span
      role="status"
      data-status={status}
      className={cn(
        "inline-flex items-center gap-[0.4em] rounded-pill px-[0.8em] py-[0.35em] text-eyebrow uppercase",
        TONE_CLASS[tone],
        className,
      )}
    >
      <Icon />
      <span>{label ?? fallback}</span>
    </span>
  );
}
