/**
 * Content Security Policy and the other response headers (task 4.1, item 7). Pure so it can be tested and reused by
 * the middleware and next.config. No `unsafe-eval` anywhere in production, no inline script without the per-request
 * nonce, the page cannot be framed, and `connect-src` lists exactly the origins the app talks to.
 */

// What the wallet stack opens connections to. WalletConnect and Coinbase Wallet are the two non-injected options.
const WALLETCONNECT_CONNECT = [
  "https://*.walletconnect.com",
  "https://*.walletconnect.org",
  "wss://*.walletconnect.com",
  "wss://*.walletconnect.org",
  "https://rpc.walletconnect.org",
  "https://api.web3modal.org",
];
const COINBASE_CONNECT = ["https://*.coinbase.com", "wss://www.walletlink.org"];
// RainbowKit's MetaMask option starts the MetaMask SDK, which opens this socket and an analytics endpoint.
const METAMASK_CONNECT = ["https://metamask-sdk.api.cx.metamask.io", "wss://metamask-sdk.api.cx.metamask.io", "https://mm-sdk-analytics.api.cx.metamask.io"];
// The public Base Sepolia RPC the wallet and viem fall back to when no private endpoint is configured.
const DEFAULT_RPC = ["https://sepolia.base.org"];
const VERIFY_FRAMES = ["https://verify.walletconnect.com", "https://verify.walletconnect.org", "https://secure.walletconnect.com", "https://keys.coinbase.com"];

export interface CspOptions {
  nonce: string;
  /** Development needs eval for React Refresh and must stay embeddable in the Arc Studio preview. */
  dev?: boolean;
  /** Browser-visible RPC URL (NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL). Only its origin is allowed. */
  rpcUrl?: string | undefined;
}

/** `https://host` for an http(s) URL, otherwise undefined. A token in the path is dropped on purpose. */
export function originOf(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "wss:" ? parsed.origin : undefined;
  } catch {
    return undefined;
  }
}

export function buildCsp({ nonce, dev = false, rpcUrl }: CspOptions): string {
  const rpc = originOf(rpcUrl);
  const connect = ["'self'", ...DEFAULT_RPC, ...(rpc ? [rpc] : []), ...WALLETCONNECT_CONNECT, ...COINBASE_CONNECT, ...METAMASK_CONNECT, ...(dev ? ["ws:", "http://localhost:*"] : [])];
  // 'strict-dynamic' lets the nonced Next bootstrap load its own chunks without listing hosts; browsers that do not
  // understand it fall back to 'self'.
  const script = dev ? ["'self'", "'unsafe-inline'", "'unsafe-eval'"] : ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'"];
  const directives: Array<[string, string[]]> = [
    ["default-src", ["'self'"]],
    ["script-src", script],
    // Component libraries inject style tags at runtime. Styles cannot run code, so inline styles are the one allowance.
    ["style-src", ["'self'", "'unsafe-inline'"]],
    ["img-src", ["'self'", "data:", "blob:", "https:"]],
    ["font-src", ["'self'", "data:"]],
    ["connect-src", connect],
    ["frame-src", ["'self'", ...VERIFY_FRAMES]],
    ["worker-src", ["'self'", "blob:"]],
    ["manifest-src", ["'self'"]],
    ["media-src", ["'self'"]],
    ["object-src", ["'none'"]],
    ["base-uri", ["'self'"]],
    ["form-action", ["'self'"]],
  ];
  if (!dev) {
    directives.push(["frame-ancestors", ["'none'"]]);
    directives.push(["upgrade-insecure-requests", []]);
  }
  return directives.map(([name, values]) => (values.length > 0 ? `${name} ${values.join(" ")}` : name)).join("; ");
}

/** Headers that do not depend on the request, applied to every response including static assets. */
export function staticSecurityHeaders(dev: boolean): Array<{ key: string; value: string }> {
  const headers = [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
    // Wallet connection opens popups that must be able to message back, so same-origin-allow-popups rather than same-origin.
    { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
  ];
  if (!dev) {
    headers.push({ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" });
    headers.push({ key: "X-Frame-Options", value: "DENY" });
  }
  return headers;
}
