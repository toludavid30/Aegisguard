// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isScrollLocked, resetScrollLock } from "@/lib/motion/scrollLock";
import { Badge } from "./Badge";
import { Button } from "./Button";
import { Card } from "./Card";
import { Dialog } from "./Dialog";
import { Pill } from "./Pill";
import { StatusPill, type Status } from "./StatusPill";

afterEach(() => {
  cleanup();
  resetScrollLock();
});

function Harness({ onClose }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>opener</button>
      <Dialog open={open} onClose={() => { setOpen(false); onClose?.(); }} title="Confirm swap" description="Check the numbers.">
        <button>first</button>
        <button>second</button>
      </Dialog>
    </>
  );
}

describe("Dialog", () => {
  it("opens as a labelled modal, moves focus inside and locks scrolling", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByText("opener"));
    const dialog = screen.getByRole("dialog", { name: "Confirm swap" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(isScrollLocked()).toBe(true);
  });

  it("traps Tab and Shift+Tab inside the panel", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByText("opener"));
    const dialog = screen.getByRole("dialog");
    for (let i = 0; i < 6; i += 1) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    for (let i = 0; i < 6; i += 1) {
      await user.tab({ shift: true });
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
  });

  it("closes on Escape, restores focus to the opener and releases the scroll lock", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    const opener = screen.getByText("opener");
    await user.click(opener);
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
    expect(isScrollLocked()).toBe(false);
  });

  it("closes from the close button and from the backdrop", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByText("opener"));
    await user.click(screen.getByRole("button", { name: "Close dialog" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(screen.getByText("opener"));
    await user.click(screen.getByTestId("dialog-backdrop"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("StatusPill", () => {
  const statuses: Status[] = ["verified", "pass", "normal", "elevated", "warning", "blocked", "halt", "pending"];

  it("always shows an icon and a text label, never colour alone", () => {
    for (const status of statuses) {
      const { container, unmount } = render(<StatusPill status={status} />);
      expect(container.querySelector("svg"), status).not.toBeNull();
      expect((container.textContent ?? "").trim().length, status).toBeGreaterThan(2);
      unmount();
    }
  });

  it("uses Midnight Abyss ink on jade and pink, never white", () => {
    for (const status of statuses) {
      const { container, unmount } = render(<StatusPill status={status} />);
      const cls = container.firstElementChild?.className ?? "";
      if (/bg-(jade|pink)\b/.test(cls)) {
        expect(cls, status).toContain("text-abyss");
        expect(cls, status).not.toMatch(/text-(white|pure|ink-on-dark)/);
      }
      unmount();
    }
  });

  it("accepts a custom label", () => {
    render(<StatusPill status="normal" label="NORMAL regime" />);
    expect(screen.getByRole("status").textContent).toContain("NORMAL regime");
  });
});

describe("Button, Pill, Badge and Card contrast rules", () => {
  it("jade and pink surfaces carry abyss ink", () => {
    const { container } = render(
      <>
        <Button>a</Button>
        <Button variant="pink">b</Button>
        <Pill tone="jade">c</Pill>
        <Pill tone="pink">d</Pill>
        <Badge tone="jade">e</Badge>
        <Badge tone="pink">f</Badge>
      </>,
    );
    for (const el of Array.from(container.children)) {
      expect(el.className).toContain("text-abyss");
      expect(el.className).not.toMatch(/text-white/);
    }
  });

  it("Button blocks clicks and reports busy while loading", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<Button loading onClick={onClick}>Swap</Button>);
    const button = screen.getByRole("button", { name: "Swap" });
    expect(button.getAttribute("aria-busy")).toBe("true");
    await user.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("Button renders a link when given an href", () => {
    render(<Button href="/docs">Docs</Button>);
    expect(screen.getByRole("link", { name: "Docs" }).getAttribute("href")).toBe("/docs");
  });

  it("Card switches surface", () => {
    const { container } = render(<Card surface="abyss">x</Card>);
    expect(container.firstElementChild?.className).toContain("text-ink-on-dark");
  });
});
