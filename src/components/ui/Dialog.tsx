"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CloseX } from "@/components/icons";
import { cn } from "@/lib/cn";
import { startScroll, stopScroll } from "@/lib/motion/scrollLock";
import { useFocusTrap } from "./useFocusTrap";

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}

/**
 * Modal dialog: focus trap, Escape and backdrop dismissal, shared scroll lock, focus returned to the opener.
 * The panel slides in 28px (design.md §4.2 overlay spring fallback); reduced motion collapses it.
 */
export function Dialog({ open, onClose, title, description, children, className }: DialogProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useFocusTrap(panelRef, open && mounted);

  useEffect(() => {
    if (!open) return;
    const owner = `dialog:${id}`;
    stopScroll(owner);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onCloseRef.current();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      startScroll(owner);
    };
  }, [open, id]);

  if (!open || !mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-[1rem]">
      <div
        aria-hidden="true"
        data-testid="dialog-backdrop"
        className="absolute inset-0 bg-abyss/55 [animation:dialog-backdrop-in_420ms_var(--ease-curtain)_both]"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={description ? `${id}-desc` : undefined}
        tabIndex={-1}
        className={cn(
          "on-light relative max-h-[90dvh] w-full max-w-[34rem] overflow-y-auto rounded-card bg-pure p-[2rem] text-ink shadow-2xl",
          "[animation:dialog-panel-in_420ms_var(--ease-curtain)_both]",
          className,
        )}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close dialog"
          className="absolute right-[1rem] top-[1rem] inline-flex h-[2.75rem] w-[2.75rem] items-center justify-center rounded-pill text-[1.25rem] text-ink hover:bg-tint"
        >
          <CloseX />
        </button>
        <h2 id={`${id}-title`} className="pr-[3rem] text-[1.5rem] font-medium leading-tight tracking-tight text-balance">
          {title}
        </h2>
        {description ? (
          <p id={`${id}-desc`} className="mt-[0.5rem] text-[0.875rem] text-ink-muted text-pretty">
            {description}
          </p>
        ) : null}
        <div className="mt-[1.25rem]">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
