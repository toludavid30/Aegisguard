import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { middleware } from "@/middleware";
import { buildCsp, originOf, staticSecurityHeaders } from "./csp";

const directive = (csp: string, name: string) => csp.split("; ").find((part) => part.startsWith(`${name} `) || part === name);

afterEach(() => vi.unstubAllEnvs());

describe("buildCsp (production)", () => {
  const csp = buildCsp({ nonce: "abc123", rpcUrl: "https://example-node.quiknode.pro/secret-token-123/" });

  it("never allows eval and never allows inline script without the nonce", () => {
    const script = directive(csp, "script-src") ?? "";
    expect(script).toContain("'nonce-abc123'");
    expect(script).toContain("'strict-dynamic'");
    expect(script).not.toContain("unsafe-eval");
    expect(script).not.toContain("unsafe-inline");
    expect(csp).not.toContain("unsafe-eval");
  });

  it("forbids framing, plugins, base-tag and cross-origin form posts", () => {
    expect(directive(csp, "frame-ancestors")).toBe("frame-ancestors 'none'");
    expect(directive(csp, "object-src")).toBe("object-src 'none'");
    expect(directive(csp, "base-uri")).toBe("base-uri 'self'");
    expect(directive(csp, "form-action")).toBe("form-action 'self'");
    expect(csp).toContain("upgrade-insecure-requests");
    expect(directive(csp, "default-src")).toBe("default-src 'self'");
  });

  it("limits connect-src to the app, the Base RPCs, the configured RPC origin, WalletConnect and Coinbase", () => {
    const connect = (directive(csp, "connect-src") ?? "").split(" ").slice(1);
    expect(connect).toContain("'self'");
    expect(connect).toContain("https://sepolia.base.org");
    expect(connect).toContain("https://example-node.quiknode.pro");
    expect(connect).toContain("wss://*.walletconnect.org");
    expect(connect).toContain("https://*.coinbase.com");
    expect(connect).toContain("wss://metamask-sdk.api.cx.metamask.io");
    expect(connect).not.toContain("*");
    expect(connect).not.toContain("https:");
    expect(connect.some((entry) => entry.startsWith("http://") || entry.startsWith("ws:"))).toBe(false);
  });

  it("allows exactly: the app, the dedicated RPC origin, the shared public Base Sepolia RPC, and the wallet services in use", () => {
    const connect = (directive(csp, "connect-src") ?? "").split(" ").slice(1).sort();
    expect(connect).toEqual(
      [
        "'self'",
        "https://example-node.quiknode.pro",
        "https://sepolia.base.org",
        "https://*.walletconnect.com",
        "https://*.walletconnect.org",
        "https://rpc.walletconnect.org",
        "https://api.web3modal.org",
        "wss://*.walletconnect.com",
        "wss://*.walletconnect.org",
        "https://*.coinbase.com",
        "wss://www.walletlink.org",
        "https://metamask-sdk.api.cx.metamask.io",
        "wss://metamask-sdk.api.cx.metamask.io",
        "https://mm-sdk-analytics.api.cx.metamask.io",
      ].sort(),
    );
    expect(connect.some((entry) => /mainnet|coinmarketcap|facilitator/i.test(entry))).toBe(false);
  });

  it("keeps the private RPC token out of the policy by allowing the origin only", () => {
    expect(csp).not.toContain("secret-token-123");
  });
});

describe("buildCsp (development)", () => {
  it("allows what hot reload needs and stays embeddable in the Arc Studio preview", () => {
    const csp = buildCsp({ nonce: "n", dev: true });
    expect(directive(csp, "script-src")).toContain("'unsafe-eval'");
    expect(directive(csp, "frame-ancestors")).toBeUndefined();
    expect(csp).not.toContain("upgrade-insecure-requests");
  });
});

describe("originOf", () => {
  it("returns the origin of https and wss URLs only", () => {
    expect(originOf("https://a.example/path?token=1")).toBe("https://a.example");
    expect(originOf("wss://b.example/x")).toBe("wss://b.example");
    expect(originOf("http://insecure.example")).toBeUndefined();
    expect(originOf("javascript:alert(1)")).toBeUndefined();
    expect(originOf("not a url")).toBeUndefined();
    expect(originOf(undefined)).toBeUndefined();
  });
});

describe("staticSecurityHeaders", () => {
  const names = (dev: boolean) => staticSecurityHeaders(dev).map((h) => h.key);

  it("sets the full set in production", () => {
    expect(names(false)).toEqual(expect.arrayContaining(["X-Content-Type-Options", "Referrer-Policy", "Permissions-Policy", "Strict-Transport-Security", "X-Frame-Options", "Cross-Origin-Opener-Policy"]));
    expect(staticSecurityHeaders(false).find((h) => h.key === "X-Frame-Options")?.value).toBe("DENY");
  });

  it("only names features browsers recognise, so no console warning", () => {
    const policy = staticSecurityHeaders(false).find((h) => h.key === "Permissions-Policy")?.value ?? "";
    expect(policy).not.toContain("interest-cohort");
  });

  it("leaves out the framing and HSTS headers in development", () => {
    expect(names(true)).not.toContain("X-Frame-Options");
    expect(names(true)).not.toContain("Strict-Transport-Security");
    expect(names(true)).toContain("X-Content-Type-Options");
  });
});

describe("middleware", () => {
  it("issues a fresh nonce per request and puts it in the policy it sends", () => {
    vi.stubEnv("NODE_ENV", "production");
    const first = middleware(new NextRequest("http://localhost/"));
    const second = middleware(new NextRequest("http://localhost/"));
    const policy = (response: Response) => response.headers.get("content-security-policy") ?? "";
    const nonce = (response: Response) => /'nonce-([^']+)'/.exec(policy(response))?.[1];
    expect(nonce(first)).toBeTruthy();
    expect(nonce(first)).not.toBe(nonce(second));
    expect(policy(first)).toContain("frame-ancestors 'none'");
    // The request header override is how Next learns the nonce for its own scripts.
    expect(first.headers.get("x-middleware-override-headers")).toContain("content-security-policy");
  });

  it("does not trust a nonce or policy sent by the client", () => {
    vi.stubEnv("NODE_ENV", "production");
    const forged = new NextRequest("http://localhost/", { headers: { "x-nonce": "attacker", "content-security-policy": "default-src *" } });
    const response = middleware(forged);
    expect(response.headers.get("content-security-policy")).not.toContain("attacker");
    expect(response.headers.get("content-security-policy")).not.toContain("default-src *");
  });
});
