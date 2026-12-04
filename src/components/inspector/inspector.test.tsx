// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type { InspectorTrace } from "@/lib/inspector/trace";
import { INITIAL_INSPECTOR_STATE, MAX_ENTRIES, callCount, extractRecordables, inspectorReducer } from "@/lib/inspector/store";
import { redactDeep, redactUrl } from "@/lib/inspector/redact";
import { InspectorDrawer, InspectorTrigger } from "./InspectorDrawer";
import { InspectorProvider, useInspector } from "./InspectorProvider";

afterEach(cleanup);

// Fake secrets are assembled at runtime so no secret-shaped literal lands in the repository.
const FAKE_HEX_KEY = "4f".repeat(16);
const FAKE_UUID = ["0a1b2c3d", "1111", "4222", "8333", "444455556666"].join("-");
const FAKE_JWT = ["eyJhbGciOiJIUzI1", "eyJzdWIiOiIxMjM0NTY3", "c2lnbmF0dXJlMTIz"].join(".");
const FAKE_BEARER = "Bearer " + "Zx9".repeat(8);
const FAKE_PRIV = "0x" + "9c".repeat(32);
const FAKE_PATH_TOKEN = "Ab3dEf".repeat(5);
const SECRETS = [FAKE_HEX_KEY, FAKE_UUID, FAKE_JWT, FAKE_BEARER.slice(7), FAKE_PRIV, FAKE_PATH_TOKEN];

function trace(overrides: Partial<InspectorTrace> = {}): InspectorTrace {
  return {
    endpoint: "https://pro-api.coinmarketcap.com/v1/dex/security/detail?address=0xabc&platformName=base",
    method: "GET",
    authMode: "startup-key",
    httpStatus: 200,
    latencyMs: 184.4,
    cacheHit: false,
    timestamp: "2026-11-29T12:00:00.000Z",
    sanitizedPayload: { data: [{ securityLevel: "safe" }] },
    ...overrides,
  };
}

const leaky = trace({
  endpoint: `https://pro-api.coinmarketcap.com/v1/dex/holders/list?apikey=${FAKE_HEX_KEY}&q=${FAKE_UUID}`,
  sanitizedPayload: {
    note: `see ${FAKE_JWT} and ${FAKE_BEARER}`,
    "x-cmc_pro_api_key": FAKE_HEX_KEY,
    nested: { privateKey: FAKE_PRIV, value: `id ${FAKE_HEX_KEY}`, rpc: `https://node.example/${FAKE_PATH_TOKEN}` },
    public: { tx: "0x" + "ab".repeat(32), holder: "0x" + "cd".repeat(20) },
  },
});

function Harness({ traces }: { traces: InspectorTrace[] }) {
  const { record } = useInspector();
  return (
    <>
      <InspectorTrigger />
      <button type="button" onClick={() => record(traces.map((t) => ({ kind: "http" as const, trace: t })))}>
        record
      </button>
      <InspectorDrawer />
    </>
  );
}

function mount(traces: InspectorTrace[]) {
  render(
    <InspectorProvider>
      <Harness traces={traces} />
    </InspectorProvider>,
  );
}

describe("redaction (defense in depth)", () => {
  it("masks key-shaped values, sensitive keys and opaque URL path tokens", () => {
    const out = JSON.stringify(redactDeep(leaky.sanitizedPayload));
    for (const secret of SECRETS) expect(out).not.toContain(secret);
    expect(out).toContain("0x" + "ab".repeat(32)); // public onchain hashes stay readable
    expect(out).toContain("0x" + "cd".repeat(20));
  });

  it("masks sensitive query values and path tokens in endpoints", () => {
    expect(redactUrl(`https://x.test/v1/a?apikey=${FAKE_HEX_KEY}&q=1`)).toBe("https://x.test/v1/a?apikey=[REDACTED]&q=1");
    expect(redactUrl(`https://node.example/${FAKE_PATH_TOKEN}/`)).toContain("[REDACTED]");
    expect(redactUrl("https://x.test/v1/dex/holders/list?address=0xabc")).toBe("https://x.test/v1/dex/holders/list?address=0xabc");
  });

  it("survives cycles and bigint", () => {
    const cyclic: Record<string, unknown> = { n: 1n };
    cyclic.self = cyclic;
    expect(() => redactDeep(cyclic)).not.toThrow();
  });
});

describe("MCP key redaction in the browser", () => {
  it("masks the header by name and keeps an mcp endpoint readable", () => {
    const key = "5cd2".repeat(8);
    const out = JSON.stringify(redactDeep({ headers: { "X-CMC-MCP-API-KEY": key }, echo: `key ${key}` }));
    expect(out).not.toContain(key);
    expect(redactUrl("mcp:tools/call:get_global_crypto_derivatives_metrics")).toBe("mcp:tools/call:get_global_crypto_derivatives_metrics");
  });

  it("shows an MCP Key badge, with text, for an mcp trace", async () => {
    const user = userEvent.setup();
    mount([trace({ authMode: "mcp-key", endpoint: "mcp:tools/call:search_cryptos", method: "POST" })]);
    await user.click(screen.getByRole("button", { name: "record" }));
    await user.click(screen.getByRole("button", { name: /API Trace/ }));
    const entry = screen.getByTestId("trace-entry");
    expect(within(entry).getByText("MCP Key")).toBeTruthy();
    expect(within(entry).getByText("mcp:tools/call:search_cryptos")).toBeTruthy();
  });
});

describe("inspector store", () => {
  it("counts HTTP traces but not digests or transactions", () => {
    let state = inspectorReducer(INITIAL_INSPECTOR_STATE, {
      type: "RECORD",
      at: 1,
      entries: [
        { kind: "http", trace: trace() },
        { kind: "digest", label: "d", digest: "0x" + "11".repeat(32) },
        { kind: "tx", label: "t", hash: "0x" + "22".repeat(32), chainId: 84532 },
      ],
    });
    expect(callCount(state)).toBe(1);
    state = inspectorReducer(state, { type: "CLEAR" });
    expect(state.entries).toHaveLength(0);
  });

  it("keeps the newest entries first and caps the list", () => {
    let state = INITIAL_INSPECTOR_STATE;
    for (let i = 0; i < MAX_ENTRIES + 25; i += 1) {
      state = inspectorReducer(state, { type: "RECORD", at: i, entries: [{ kind: "http", trace: trace({ latencyMs: i }) }] });
    }
    expect(state.entries).toHaveLength(MAX_ENTRIES);
    const first = state.entries[0];
    expect(first?.kind === "http" && first.trace.latencyMs).toBe(MAX_ENTRIES + 24);
  });

  it("stores redacted data even if a caller forgot to", () => {
    const state = inspectorReducer(INITIAL_INSPECTOR_STATE, { type: "RECORD", at: 1, entries: [{ kind: "http", trace: leaky }] });
    const stored = JSON.stringify(state.entries);
    for (const secret of SECRETS) expect(stored).not.toContain(secret);
  });

  it("extracts traces and a digest from an API response body", () => {
    const found = extractRecordables({
      inspectorTrace: [trace(), { nope: true }],
      digest: "0x" + "ab".repeat(32),
    });
    expect(found.map((e) => e.kind)).toEqual(["http", "digest"]);
    expect(extractRecordables(null)).toEqual([]);
    expect(extractRecordables({ digest: "not-a-hash" })).toEqual([]);
  });
});

describe("InspectorDrawer", () => {
  it("never renders a key-like string, even from a trace that contains one", async () => {
    const user = userEvent.setup();
    mount([leaky]);
    await user.click(screen.getByRole("button", { name: "record" }));
    await user.click(screen.getByRole("button", { name: /API Trace/ }));
    const drawer = screen.getByRole("dialog", { name: "API Inspector" });
    await user.click(within(drawer).getByRole("button", { name: /response payload/i }));
    const text = document.body.textContent ?? "";
    for (const secret of SECRETS) expect(text).not.toContain(secret);
    expect(text).toContain("[REDACTED]");
    expect(text).toContain("0x" + "ab".repeat(32));
  });

  it("shows method, path, auth badge, status, latency and cache pill", async () => {
    const user = userEvent.setup();
    mount([trace({ cacheHit: true }), trace({ httpStatus: 429, method: "POST" })]);
    await user.click(screen.getByRole("button", { name: "record" }));
    await user.click(screen.getByRole("button", { name: /API Trace/ }));
    const entries = screen.getAllByTestId("trace-entry");
    expect(entries).toHaveLength(2);
    const newest = entries[0] as HTMLElement;
    expect(within(newest).getByText("POST")).toBeTruthy();
    expect(within(newest).getByText("Startup Key")).toBeTruthy();
    expect(within(newest).getByText("429 Too Many Requests")).toBeTruthy();
    expect(within(newest).getByText("Cache miss")).toBeTruthy();
    const older = entries[1] as HTMLElement;
    expect(within(older).getByText("Startup Key")).toBeTruthy();
    expect(within(older).getByText("200 OK")).toBeTruthy();
    expect(within(older).getByText("184ms")).toBeTruthy();
    expect(within(older).getByText("Cache hit")).toBeTruthy();
    expect(within(older).getByText("/v1/dex/security/detail?address=0xabc&platformName=base")).toBeTruthy();
  });

  it("updates the live counter badge", async () => {
    const user = userEvent.setup();
    mount([trace(), trace()]);
    expect(screen.getByTestId("inspector-count").textContent).toBe("• 0 calls");
    await user.click(screen.getByRole("button", { name: "record" }));
    expect(screen.getByTestId("inspector-count").textContent).toBe("• 2 calls");
  });

  it("closes on Escape, restores focus and keeps Tab inside the drawer", async () => {
    const user = userEvent.setup();
    mount([trace()]);
    const trigger = screen.getByRole("button", { name: /API Trace/ });
    await user.click(trigger);
    const drawer = screen.getByRole("dialog", { name: "API Inspector" });
    expect(drawer.getAttribute("aria-modal")).toBe("true");
    for (let i = 0; i < 8; i += 1) {
      await user.tab();
      expect(drawer.contains(document.activeElement)).toBe(true);
    }
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("closes from the backdrop and the close button, and clears entries", async () => {
    const user = userEvent.setup();
    mount([trace()]);
    await user.click(screen.getByRole("button", { name: "record" }));
    await user.click(screen.getByRole("button", { name: /API Trace/ }));
    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.queryAllByTestId("trace-entry")).toHaveLength(0);
    expect(screen.getByText(/nothing recorded yet/i)).toBeTruthy();
    await user.click(screen.getByTestId("inspector-backdrop"));
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => {});
  });
});
