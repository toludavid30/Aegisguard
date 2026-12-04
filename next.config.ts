import type { NextConfig } from "next";
import path from "node:path";
import { staticSecurityHeaders } from "./src/lib/security/csp";
import { STUBBED_OPTIONAL_MODULES } from "./src/lib/stubs/optional-modules";

const isProduction = process.env.NODE_ENV === "production";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  outputFileTracingRoot: process.cwd(),
  // `page.dev.tsx` files (the /dev/kit design page) only exist in development: a production build ignores them.
  pageExtensions: isProduction ? ["tsx", "ts"] : ["tsx", "ts", "dev.tsx"],
  // Lets the Arc Studio preview origin load dev assets and HMR.
  // Wallet libraries pull in optional packages that are never used in the browser (React Native storage, Node logging
  // helpers) and a few dynamic imports of a payment add-on this app does not install. They are aliased to a stub module
  // by exact specifier, never by wildcard, so a new missing import still fails the build.
  webpack: (config) => {
    const stub = path.resolve(process.cwd(), "src/lib/stubs/unavailable.ts");
    config.resolve.alias = {
      ...config.resolve.alias,
      "@react-native-async-storage/async-storage": false,
      "pino-pretty": false,
      ...Object.fromEntries(STUBBED_OPTIONAL_MODULES.map((specifier) => [`${specifier}$`, stub])),
    };
    config.externals = [...(config.externals ?? []), "lokijs", "encoding"];
    return config;
  },
  turbopack: {
    resolveAlias: Object.fromEntries(STUBBED_OPTIONAL_MODULES.map((specifier) => [specifier, "./src/lib/stubs/unavailable.ts"])),
  },
  // The Content-Security-Policy itself carries a per-request nonce, so middleware sets it (src/middleware.ts).
  async headers() {
    return [{ source: "/:path*", headers: staticSecurityHeaders(!isProduction) }];
  },
  allowedDevOrigins: ["*.preview.studio.arc.io"],
};

export default nextConfig;
