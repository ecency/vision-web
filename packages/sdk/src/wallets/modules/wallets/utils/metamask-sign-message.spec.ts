import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EcencyWalletCurrency } from "../enums";

const SOL = "J2xccRtuG43drESLYznHhLhQkLTdfepcKYbiQ9BsJVaf";
const BTC = "bc1qmvlsp4pf7fc48q7vt9p93mq36m09ye5httefcq";
const ETH = "0x4a62316623ad457f02cdc5d997ded67a383ec569";

const { signMessage, request, connect } = vi.hoisted(() => ({
  signMessage: vi.fn(),
  request: vi.fn(),
  connect: vi.fn(async (): Promise<unknown> => ({}))
}));

vi.mock("@wallet-standard/app", () => ({
  getWallets: () => ({
    get: () => [
      {
        name: "MetaMask",
        accounts: [{ address: "other" }, { address: SOL }],
        features: {
          "standard:connect": { connect },
          "solana:signMessage": { signMessage }
        }
      },
      { name: "MetaMask", accounts: [], features: { "sats-connect:": { provider: { request } } } }
    ]
  })
}));

import { buildWalletSignupMessage, signWalletMessage } from "./metamask-sign-message";

describe("signWalletMessage", () => {
  const ethereum = { request: vi.fn(async () => "0xsig") };
  beforeEach(() => vi.stubGlobal("window", { ethereum }));
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  // The signup service checks signatures over exactly this text.
  it("builds the text the signup service expects", () => {
    const keys = {
      ownerPublicKey: "STM1",
      activePublicKey: "STM2",
      postingPublicKey: "STM3",
      memoPublicKey: "STM4"
    };
    expect(buildWalletSignupMessage("alice", EcencyWalletCurrency.SOL, SOL, keys)).toBe(
      `Create Hive account on ecency.com\nUsername: alice\nWallet: SOL ${SOL}\n` +
        "Owner key: STM1\nActive key: STM2\nPosting key: STM3\nMemo key: STM4"
    );
  });

  it.each([EcencyWalletCurrency.ETH, EcencyWalletCurrency.BNB])("signs %s with personal_sign", async (currency) => {
    expect(await signWalletMessage(currency, ETH, "text")).toBe("0xsig");
    expect(ethereum.request).toHaveBeenCalledWith({ method: "personal_sign", params: ["text", ETH] });
  });

  it("signs SOL with the named account and answers base58", async () => {
    signMessage.mockResolvedValue([{ signature: new Uint8Array([0, 1, 2]) }]);
    expect(await signWalletMessage(EcencyWalletCurrency.SOL, SOL, "text")).toBe("15T");
    const [input] = signMessage.mock.calls[0];
    expect(input.account.address).toBe(SOL);
    expect(new TextDecoder().decode(input.message)).toBe("text");
  });

  it("takes the SOL account the connect call answered when the wallet's own list lags", async () => {
    signMessage.mockResolvedValue([{ signature: new Uint8Array([1]) }]);
    connect.mockResolvedValueOnce({ accounts: [{ address: "just-connected" }] });
    expect(await signWalletMessage(EcencyWalletCurrency.SOL, "just-connected", "text")).toBe("2");
  });

  it("signs BTC with BIP-322", async () => {
    request.mockImplementation(async (method: string) =>
      method === "getAddresses" ? { result: { addresses: [{ address: BTC }] } } : { result: { signature: "AkcwRAIg" } }
    );
    expect(await signWalletMessage(EcencyWalletCurrency.BTC, BTC, "text")).toBe("AkcwRAIg");
    expect(request).toHaveBeenLastCalledWith("signMessage", { address: BTC, message: "text", protocol: "BIP322" });
  });

  it("does not sign with another account", async () => {
    request.mockResolvedValue({ result: { addresses: [{ address: "bc1qother" }] } });
    await expect(signWalletMessage(EcencyWalletCurrency.BTC, BTC, "text")).rejects.toThrow("ACCOUNT_MISMATCH");
    await expect(signWalletMessage(EcencyWalletCurrency.SOL, "unknown", "text")).rejects.toThrow("ACCOUNT_MISMATCH");
    expect(signMessage).not.toHaveBeenCalled();
  });

  it("reports a closed BTC prompt as a cancel", async () => {
    request.mockImplementation(async (method: string) =>
      method === "getAddresses" ? { result: { addresses: [{ address: BTC }] } } : { error: { code: -32000 } }
    );
    await expect(signWalletMessage(EcencyWalletCurrency.BTC, BTC, "text")).rejects.toMatchObject({ code: 4001 });
  });
});
