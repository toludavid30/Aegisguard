"use client";

import { useId, useMemo, useState } from "react";
import { redactDeep } from "@/lib/inspector/redact";

const MAX_CHARS = 24_000;

type Token = { text: string; kind: "key" | "string" | "number" | "literal" | "plain" };

const TOKEN_PATTERN = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b/g;

/** Splits pretty-printed JSON into coloured tokens without ever using innerHTML. */
export function tokenizeJson(source: string): Token[] {
  const tokens: Token[] = [];
  let last = 0;
  for (const match of source.matchAll(TOKEN_PATTERN)) {
    const index = match.index ?? 0;
    if (index > last) tokens.push({ text: source.slice(last, index), kind: "plain" });
    if (match[1] !== undefined) {
      if (match[2] !== undefined) {
        tokens.push({ text: match[1], kind: "key" });
        tokens.push({ text: match[2], kind: "plain" });
      } else {
        tokens.push({ text: match[1], kind: "string" });
      }
    } else if (match[3] !== undefined) tokens.push({ text: match[3], kind: "number" });
    else tokens.push({ text: match[0], kind: "literal" });
    last = index + match[0].length;
  }
  if (last < source.length) tokens.push({ text: source.slice(last), kind: "plain" });
  return tokens;
}

const KIND_CLASS: Record<Token["kind"], string> = {
  key: "text-jade",
  string: "text-pink",
  number: "text-ink-on-dark",
  literal: "text-jade",
  plain: "text-ink-on-dark-muted",
};

function summarize(value: unknown): string {
  if (Array.isArray(value)) return `Array · ${value.length} items`;
  if (value !== null && typeof value === "object") return `Object · ${Object.keys(value).length} keys`;
  return typeof value;
}

/** Collapsible, syntax-highlighted JSON. The value is redacted again here, so nothing unredacted can ever render. */
export function JsonViewer({ value, label = "Response payload" }: { value: unknown; label?: string }) {
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  const safe = useMemo(() => redactDeep(value), [value]);
  const text = useMemo(() => {
    if (!expanded) return "";
    const full = JSON.stringify(safe, null, 2) ?? "undefined";
    return full.length > MAX_CHARS ? `${full.slice(0, MAX_CHARS)}\n… truncated (${full.length - MAX_CHARS} more characters)` : full;
  }, [safe, expanded]);
  const tokens = useMemo(() => (expanded ? tokenizeJson(text) : []), [expanded, text]);

  return (
    <div className="rounded-control border border-white/10 bg-black/20">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setExpanded((open) => !open)}
        className="flex min-h-[2.75rem] w-full items-center justify-between gap-[0.75rem] px-[0.875rem] text-left text-[0.8125rem] text-ink-on-dark"
      >
        <span className="font-medium">{label}</span>
        <span className="font-mono text-[0.75rem] text-ink-on-dark-muted">
          {summarize(safe)} · {expanded ? "Hide" : "Show"}
        </span>
      </button>
      {expanded ? (
        <pre
          id={panelId}
          tabIndex={0}
          aria-label={`${label} (JSON)`}
          className="max-h-[22rem] overflow-auto border-t border-white/10 p-[0.875rem] font-mono text-[0.75rem] leading-relaxed"
        >
          {tokens.map((token, index) => (
            <span key={index} className={KIND_CLASS[token.kind]}>
              {token.text}
            </span>
          ))}
        </pre>
      ) : null}
    </div>
  );
}
