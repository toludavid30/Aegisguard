import { expect, test } from "@playwright/test";

test.describe("security headers on the production build", () => {
  test("every page carries the CSP, framing and sniffing protections", async ({ request }) => {
    for (const path of ["/", "/radar", "/swap", "/agent"]) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(200);
      const h = response.headers();
      const csp = h["content-security-policy"] ?? "";
      expect(csp, path).toContain("frame-ancestors 'none'");
      expect(csp, path).toContain("object-src 'none'");
      expect(csp, path).toMatch(/script-src [^;]*'nonce-[A-Za-z0-9+/=]+'/);
      expect(csp, path).not.toContain("unsafe-eval");
      expect(/script-src[^;]*unsafe-inline/.test(csp), path).toBe(false);
      expect(h["x-content-type-options"], path).toBe("nosniff");
      expect(h["x-frame-options"], path).toBe("DENY");
      expect(h["referrer-policy"], path).toBe("strict-origin-when-cross-origin");
      expect(h["permissions-policy"], path).toContain("camera=()");
      expect(h["strict-transport-security"], path).toContain("max-age=");
      expect(h["x-powered-by"], path).toBeUndefined();
    }
  });

  test("each response gets its own nonce, and the page's scripts carry it", async ({ request }) => {
    const nonces: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const response = await request.get("/");
      const nonce = /'nonce-([^']+)'/.exec(response.headers()["content-security-policy"] ?? "")?.[1];
      expect(nonce).toBeTruthy();
      nonces.push(nonce as string);
      const html = await response.text();
      expect(html).toContain(`nonce="${nonce}"`);
    }
    expect(new Set(nonces).size).toBe(3);
  });

  test("API responses are no-store and carry the same protections", async ({ request }) => {
    const response = await request.get("/api/regime");
    expect(response.headers()["cache-control"]).toContain("no-store");
    expect(response.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(response.headers()["x-content-type-options"]).toBe("nosniff");
  });

  test("the browser refuses injected inline handlers and eval", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const result = await page.evaluate(async () => {
      document.body.insertAdjacentHTML("beforeend", '<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" onload="window.__pwn = 1">');
      await new Promise((resolve) => setTimeout(resolve, 300));
      let evalBlocked = false;
      try {
         
        eval("1 + 1");
      } catch {
        evalBlocked = true;
      }
      return { pwned: (window as unknown as { __pwn?: number }).__pwn === 1, evalBlocked };
    });
    expect(result.pwned).toBe(false);
    expect(result.evalBlocked).toBe(true);
  });

  test("a state-changing route refuses a cross-site style form post", async ({ request }) => {
    const form = await request.post("/api/attest", { headers: { "content-type": "application/x-www-form-urlencoded" }, data: "user=0x0&tokenOut=0x0" });
    expect(form.status()).toBe(415);
    const text = await request.post("/api/agent/audit", { headers: { "content-type": "text/plain" }, data: "{}" });
    expect(text.status()).toBe(415);
  });
});
