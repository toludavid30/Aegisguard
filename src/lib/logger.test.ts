import { afterEach, describe, expect, it, vi } from "vitest";
import { REDACTED, logger, redact } from "./logger";

const FAKE_PK = `0x${"ab".repeat(32)}`;

describe("redact", () => {
  it("masks keys matching key|secret|private|authorization case-insensitively", () => {
    const out = redact({
      CMC_PRO_API_KEY: "abc",
      relayerPrivateKey: "def",
      clientSecret: "ghi",
      Authorization: "Bearer xyz",
      safe: "visible",
    });
    expect(out).toEqual({
      CMC_PRO_API_KEY: REDACTED,
      relayerPrivateKey: REDACTED,
      clientSecret: REDACTED,
      Authorization: REDACTED,
      safe: "visible",
    });
  });

  it("masks the MCP API key header under any casing, and its value anywhere in a string", () => {
    const out = redact({ "X-CMC-MCP-API-KEY": "k", "x-cmc-mcp-api-key": "k", headers: { "X-Cmc-Mcp-Api-Key": "k" } }) as Record<string, unknown>;
    expect(JSON.stringify(out)).not.toContain('"k"');
    expect(out["X-CMC-MCP-API-KEY"]).toBe(REDACTED);
  });

  it("redacts nested objects and arrays", () => {
    const out = redact({ headers: { authorization: "t", list: [{ apiKey: "k", n: 1 }] } });
    expect(JSON.stringify(out)).not.toContain('"t"');
    expect(out).toEqual({ headers: { authorization: REDACTED, list: [{ apiKey: REDACTED, n: 1 }] } });
  });

  it("masks private-key-shaped values under innocuous keys", () => {
    const out = redact({ note: `signer ${FAKE_PK} failed` });
    expect(JSON.stringify(out)).not.toContain(FAKE_PK);
  });

  it("handles circular references, errors and bigint", () => {
    const loop: Record<string, unknown> = { id: 1n };
    loop.self = loop;
    const out = redact({ loop, err: new Error(`bad ${FAKE_PK}`) });
    expect(JSON.stringify(out)).toContain("[Circular]");
    expect(JSON.stringify(out)).not.toContain(FAKE_PK);
  });
});

describe("logger", () => {
  afterEach(() => vi.restoreAllMocks());

  it("writes one redacted JSON line per call", () => {
    const write = vi.spyOn(process.stdout, "write").mockReturnValue(true);
    logger.info("hello", { secretToken: "s3cr3t", ok: true });
    const line = String(write.mock.calls[0]?.[0]);
    expect(line.endsWith("\n")).toBe(true);
    const parsed = JSON.parse(line) as Record<string, unknown>;
    expect(parsed).toMatchObject({ level: "info", message: "hello", secretToken: REDACTED, ok: true });
    expect(line).not.toContain("s3cr3t");
  });
});
