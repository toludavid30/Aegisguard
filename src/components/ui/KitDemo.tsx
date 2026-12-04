"use client";

import { useState } from "react";
import { AegisMark, ArrowRight, ArrowUpRight, BlockBar, CloseX, MenuGrid, RadarPulse, ShieldCheck, WarnTriangle } from "@/components/icons";
import { Badge } from "./Badge";
import { Button } from "./Button";
import { Card } from "./Card";
import { Dialog } from "./Dialog";
import { Pill } from "./Pill";
import { StatusPill, type Status } from "./StatusPill";

const STATUSES: Status[] = ["verified", "pass", "normal", "elevated", "warning", "blocked", "halt", "pending"];
const ICONS = { AegisMark, ShieldCheck, RadarPulse, ArrowRight, ArrowUpRight, MenuGrid, CloseX, WarnTriangle, BlockBar };

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-[1rem]">
      <h2 className="text-[1.5rem] font-medium tracking-tight">{title}</h2>
      <div className="flex flex-wrap items-center gap-[0.75rem]">{children}</div>
    </section>
  );
}

/** Every primitive in one place. Only compiled in development (see pageExtensions in next.config.ts). */
export function KitDemo() {
  const [open, setOpen] = useState(false);
  return (
    <main className="mx-auto max-w-shell space-y-[3rem] px-[2rem] py-[3rem]">
      <header className="flex items-center gap-[0.75rem] text-[1.875rem] font-semibold">
        <AegisMark className="text-[1.875rem]" /> AegisGuard design kit
      </header>

      <Section title="Buttons">
        <Button>Primary</Button>
        <Button variant="pink">Pink</Button>
        <Button variant="dark">Dark</Button>
        <Button variant="outline">Outline</Button>
        <Button variant="ghost">Ghost</Button>
        <Button trailing={<ArrowRight />}>With icon</Button>
        <Button loading>Loading</Button>
        <Button disabled>Disabled</Button>
        <Button href="#kit" variant="outline" trailing={<ArrowUpRight />}>As link</Button>
      </Section>

      <Section title="Pills and badges">
        <Pill tone="jade">Jade</Pill>
        <Pill tone="pink">Pink</Pill>
        <Pill tone="abyss">Abyss</Pill>
        <Pill tone="tint">Tint</Pill>
        <Pill tone="outline" interactive>Interactive</Pill>
        <Badge tone="jade" icon={<ShieldCheck />}>Attested</Badge>
        <Badge tone="pink" icon={<WarnTriangle />}>Flagged</Badge>
        <Badge mono>0x4200...0006</Badge>
        <Badge tone="abyss" mono>1500 bps</Badge>
      </Section>

      <Section title="Status (colour, icon and text together)">
        {STATUSES.map((status) => (
          <StatusPill key={status} status={status} />
        ))}
        <StatusPill status="normal" label="NORMAL regime" />
      </Section>

      <Section title="Cards">
        <Card className="w-[22rem]">
          <Badge tone="jade">Light</Badge>
          <h3 className="mt-[0.75rem] text-[1.5rem] font-medium">Editorial card</h3>
          <p className="mt-[0.5rem] text-ink-muted">Hairline border on a white surface.</p>
        </Card>
        <Card surface="abyss" lift className="w-[22rem]">
          <Badge tone="pink">Abyss</Badge>
          <h3 className="mt-[0.75rem] text-[1.5rem] font-medium">Monolith card</h3>
          <p className="mt-[0.5rem] text-ink-on-dark-muted">Lifts on pointer hover only.</p>
        </Card>
      </Section>

      <Section title="Icons">
        {Object.entries(ICONS).map(([name, Icon]) => (
          <span key={name} className="inline-flex flex-col items-center gap-[0.35rem] text-[1.75rem]">
            <Icon />
            <span className="text-eyebrow text-ink-muted">{name}</span>
          </span>
        ))}
      </Section>

      <Section title="Dialog">
        <Button variant="dark" onClick={() => setOpen(true)}>Open dialog</Button>
        <Dialog open={open} onClose={() => setOpen(false)} title="Focus trap and Escape" description="Tab cycles inside; Escape or the backdrop closes it.">
          <div className="flex gap-[0.75rem]">
            <Button onClick={() => setOpen(false)}>Confirm</Button>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </Dialog>
      </Section>

      <section className="rounded-card bg-abyss p-[2rem] text-ink-on-dark">
        <h2 className="text-[1.5rem] font-medium">Type on Midnight Abyss</h2>
        <p className="mt-[0.5rem] font-mono text-jade tabular">0x4200000000000000000000000000000000000006</p>
        <p className="mt-[0.25rem] font-mono text-pink tabular">GoPlusRiskBlocked(16)</p>
        <p className="mt-[1rem] font-serif text-[4rem] italic leading-none">AegisGuard</p>
      </section>
    </main>
  );
}
