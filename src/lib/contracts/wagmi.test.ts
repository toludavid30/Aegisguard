// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { createWagmiConfig, readPublicEnv } from "./wagmi";

describe("createWagmiConfig", () => {
  it("serves Base Sepolia only, with a transport for it", () => {
    const config = createWagmiConfig({});
    expect(config.chains.map((chain) => chain.id)).toEqual([84532]);
    expect(Object.keys(config._internal.transports).sort()).toEqual(["84532"]);
  });

  it("is built for server rendering", () => {
    expect(createWagmiConfig({})._internal.ssr).toBe(true);
  });

  it("lists WalletConnect wallets only when a project id exists", () => {
    const without = createWagmiConfig({}).connectors.length;
    const withId = createWagmiConfig({ walletConnectProjectId: "demo-project-id" }).connectors.length;
    expect(withId).toBeGreaterThan(without);
  });

  it("reads only NEXT_PUBLIC values", () => {
    const keys = Object.keys(readPublicEnv());
    expect(keys.sort()).toEqual(["baseSepoliaRpcUrl", "walletConnectProjectId"]);
  });
});
