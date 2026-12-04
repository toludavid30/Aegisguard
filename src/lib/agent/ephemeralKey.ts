import { isHex, type Address } from "viem";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";

/**
 * The test agent's wallet. The key is generated in this browser tab, kept only in sessionStorage (it disappears when
 * the tab closes) and used to sign agent transactions locally. It is never sent anywhere: callers receive an account
 * object that can sign but cannot reveal the key. A throwaway key for a testnet demo, never for real funds.
 */
const STORAGE_KEY = "aegisguard.agent.session.v1";

export interface SessionStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface AgentWallet {
  address: Address;
  account: PrivateKeyAccount;
}

const PRIVATE_KEY = /^0x[0-9a-fA-F]{64}$/;

function walletFrom(privateKey: `0x${string}`): AgentWallet {
  const account = privateKeyToAccount(privateKey);
  return { address: account.address, account };
}

/** The saved agent for this tab, or null. A malformed stored value is discarded, never used. */
export function loadAgent(store: SessionStore): AgentWallet | null {
  const raw = store.getItem(STORAGE_KEY);
  if (raw === null) return null;
  if (!PRIVATE_KEY.test(raw) || !isHex(raw)) {
    store.removeItem(STORAGE_KEY);
    return null;
  }
  return walletFrom(raw);
}

export function createAgent(store: SessionStore, generate: () => `0x${string}` = generatePrivateKey): AgentWallet {
  const privateKey = generate();
  store.setItem(STORAGE_KEY, privateKey);
  return walletFrom(privateKey);
}

export function discardAgent(store: SessionStore): void {
  store.removeItem(STORAGE_KEY);
}
