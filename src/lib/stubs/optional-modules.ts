/**
 * The only specifiers stubbed out, exact and not a wildcard: imports in @coinbase/cdp-sdk (pulled in by
 * @base-org/account, which @wagmi/connectors loads for the Coinbase wallet). The add-on packages are optional peers that
 * this app does not install and never calls; they resolve to ./unavailable.ts. stubs.test.ts checks this list against the installed SDK, so an upgrade that adds one fails loudly.
 */
export const STUBBED_OPTIONAL_MODULES = ["core/client", "core/schemas", "core/server", "evm", "evm/auth-capture/client", "evm/batch-settlement/client", "evm/exact/client", "evm/exact/server", "evm/exact/v1/client", "evm/upto/client", "evm/upto/server", "express", "extensions/bazaar", "extensions/builder-code", "fetch", "svm/exact/client", "svm/exact/server", "svm/exact/v1/client", "svm/upto/client", "svm/upto/server"].map((path) => `@x402/${path}`); // allow-x402: optional peer of @coinbase/cdp-sdk, stubbed; not used by AegisGuard
