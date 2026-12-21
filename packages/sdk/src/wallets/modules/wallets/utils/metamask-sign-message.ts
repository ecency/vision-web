import bs58 from "bs58";
import { EcencyWalletCurrency } from "../enums";
import { signBtcMessage } from "./metamask-btc-transfer";

export interface WalletSignupKeys {
  ownerPublicKey: string;
  activePublicKey: string;
  postingPublicKey: string;
  memoPublicKey: string;
}

/**
 * The text a wallet signs to create a Hive account. The signup service builds the
 * same one from the request, so any change here has to be made there first.
 */
export function buildWalletSignupMessage(
  username: string,
  currency: EcencyWalletCurrency,
  address: string,
  keys: WalletSignupKeys
): string {
  return [
    "Create Hive account on ecency.com",
    `Username: ${username}`,
    `Wallet: ${currency} ${address}`,
    `Owner key: ${keys.ownerPublicKey}`,
    `Active key: ${keys.activePublicKey}`,
    `Posting key: ${keys.postingPublicKey}`,
    `Memo key: ${keys.memoPublicKey}`
  ].join("\n");
}

interface SolanaAccount {
  address: string;
}

interface SolanaWallet {
  name: string;
  accounts: readonly SolanaAccount[];
  features: {
    "standard:connect"?: { connect: () => Promise<{ accounts?: readonly SolanaAccount[] } | undefined> };
    "solana:signMessage"?: {
      signMessage: (input: {
        account: SolanaAccount;
        message: Uint8Array;
      }) => Promise<ReadonlyArray<{ signature: Uint8Array }>>;
    };
  };
}

async function signSolMessage(address: string, message: string): Promise<string> {
  const { getWallets } = await import("@wallet-standard/app");
  const wallet = (getWallets().get() as unknown as SolanaWallet[]).find(
    (w) =>
      w.name.toLowerCase().includes("metamask") &&
      w.features["standard:connect"] &&
      w.features["solana:signMessage"]
  );
  if (!wallet) {
    throw new Error("MetaMask Solana wallet not found. Enable Solana in MetaMask settings.");
  }

  // The accounts the connect call answers; wallet.accounts may lag behind.
  const connected = await wallet.features["standard:connect"]!.connect();
  const account = [...(connected?.accounts ?? []), ...wallet.accounts].find((a) => a.address === address);
  if (!account) {
    throw new Error("ACCOUNT_MISMATCH");
  }

  const [signed] = await wallet.features["solana:signMessage"]!.signMessage({
    account,
    message: new TextEncoder().encode(message)
  });
  return bs58.encode(signed.signature);
}

/**
 * Sign a text in MetaMask with the key of `address` on its own chain: `personal_sign`
 * for ETH and BNB (0x hex), ed25519 for SOL (base58), BIP-322 for BTC (base64).
 * Rejects with ACCOUNT_MISMATCH when MetaMask is on another SOL or BTC account.
 */
export async function signWalletMessage(
  currency: EcencyWalletCurrency,
  address: string,
  message: string
): Promise<string> {
  switch (currency) {
    case EcencyWalletCurrency.ETH:
    case EcencyWalletCurrency.BNB:
      if (!window.ethereum) throw new Error("MetaMask is not available");
      return (await window.ethereum.request({
        method: "personal_sign",
        params: [message, address]
      })) as string;
    case EcencyWalletCurrency.SOL:
      return signSolMessage(address, message);
    case EcencyWalletCurrency.BTC:
      return signBtcMessage(address, message);
    default:
      throw new Error(`Signing with ${currency} is not supported`);
  }
}
