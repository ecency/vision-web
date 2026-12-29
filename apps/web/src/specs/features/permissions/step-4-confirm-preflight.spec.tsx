import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { useActiveAccount } from "@/core/hooks/use-active-account";

const state = vi.hoisted(() => ({
  signerPub: "STM_ACTIVE",
  account: null as any,
  errors: [] as string[],
  // The node takes it: the account is what the operation says.
  broadcast: vi.fn(async ([[, op]]: any) => {
    Object.assign(state.account, op);
    return { id: "tx" };
  })
}));

// What the browser holds to sign with. PUB(x) is the public key of x.
const stored = vi.hoisted(() => ({
  user: { username: "alice", accessToken: "token", postingKey: "5Jold" } as any,
  sessionKey: "5Jheld" as string | null,
  store: {
    signingKey: "5Jheld" as string | null,
    addUser: (user: any) => void (stored.user = user),
    setSigningKey: (key: string) => void (stored.store.signingKey = key)
  }
}));

vi.mock("@/core/hooks/use-active-account");
vi.mock("@tanstack/react-query", async () => {
  const actual = await vi.importActual("@tanstack/react-query");
  return {
    ...actual,
    useQueryClient: vi.fn(() => ({
      cancelQueries: vi.fn(async () => {}),
      fetchQuery: vi.fn(async () => state.account),
      setQueryData: vi.fn(),
      invalidateQueries: vi.fn()
    }))
  };
});
vi.mock("@/features/shared", () => ({
  error: (msg: string) => state.errors.push(msg),
  success: vi.fn()
}));
vi.mock("@/features/shared/key-or-hot", () => ({
  KeyOrHot: ({ onKey }: any) => (
    <button
      onClick={() =>
        onKey({ createPublic: () => ({ toString: () => state.signerPub }) })
      }
    >
      sign-with-key
    </button>
  )
}));
vi.mock("@/features/ui", () => ({
  Button: ({ children, onClick }: any) => <button onClick={onClick}>{children}</button>
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
  getAccountFullQueryOptions: (u: string) => ({ queryKey: ["acc", u] }),
  dedupeAndSortKeyAuths: (existing: any[], additions: any[]) => [...existing, ...additions],
  PrivateKey: {
    fromString: (wif: string) => ({
      createPublic: () => ({ toString: () => `PUB(${wif})` })
    })
  },
  broadcastOperations: (...args: any[]) => state.broadcast(...args)
}));
vi.mock("@ecency/sdk/wallets", () => ({
  deriveHiveMasterPasswordKeys: () => ({
    owner: "5Jowner", active: "5Jactive", posting: "5Jposting", memo: "5Jmemo",
    ownerPubkey: "PUB(5Jowner)", activePubkey: "PUB(5Jactive)",
    postingPubkey: "PUB(5Jposting)", memoPubkey: "PUB(5Jmemo)"
  })
}));
vi.mock("@/app/(dynamicPages)/profile/[username]/permissions/_hooks", () => ({
  useKeyDerivationStore: (selector: any) => selector({ setMultipleDerivations: vi.fn() })
}));
vi.mock("@/providers/sdk/web-broadcast-adapter", () => ({
  getWebBroadcastAdapter: () => ({ broadcastWithKeychain: vi.fn() })
}));
vi.mock("@/api/mutations/update-account-keys-cache", () => ({
  updateAccountKeysCache: vi.fn()
}));

vi.mock("@/core/global-store", () => ({
  useGlobalStore: Object.assign((select: any) => select(stored.store), {
    getState: () => stored.store
  })
}));
vi.mock("@/utils/user-token", () => ({ getUser: () => stored.user }));
vi.mock("@/utils/session-active-key", () => ({
  getSessionActiveKey: () => stored.sessionKey,
  setSessionActiveKey: (key: string) => void (stored.sessionKey = key)
}));

import { Step4Confirm } from "@/app/(dynamicPages)/profile/[username]/permissions/_components/add-keys-steps/step-4-confirm";

const account = {
  name: "alice",
  json_metadata: "",
  owner: { weight_threshold: 1, account_auths: [], key_auths: [["STM_OWNER", 1]] },
  active: { weight_threshold: 1, account_auths: [], key_auths: [["STM_ACTIVE", 1]] },
  posting: { weight_threshold: 1, account_auths: [], key_auths: [["STM_POSTING", 1]] },
  memo_key: "STM_MEMO"
};

const noRevoke = { owner: [], active: [], posting: [], memo: [] };

describe("Step4Confirm - key preflight", () => {
  beforeEach(() => {
    state.errors = [];
    state.broadcast.mockClear();
    (useActiveAccount as any).mockReturnValue({ activeUser: { username: "alice" } });
    state.account = JSON.parse(JSON.stringify(account));
  });

  it("refuses to broadcast with a key that is not the owner key", async () => {
    state.signerPub = "STM_ACTIVE";
    render(
      <Step4Confirm masterPassword="P5new" keysToRevokeByAuthority={noRevoke} onBack={vi.fn()} onSuccess={vi.fn()} />
    );
    fireEvent.click(screen.getByText("sign-with-key"));

    await waitFor(() => expect(state.errors).toHaveLength(1));
    expect(state.errors[0]).toBe("permissions.keys.error-key-authority");
    expect(state.broadcast).not.toHaveBeenCalled();
  });

  it("broadcasts an account_update adding the four new keys when signed with the owner key", async () => {
    state.signerPub = "STM_OWNER";
    const onSuccess = vi.fn();
    render(
      <Step4Confirm masterPassword="P5new" keysToRevokeByAuthority={noRevoke} onBack={vi.fn()} onSuccess={onSuccess} />
    );
    fireEvent.click(screen.getByText("sign-with-key"));

    await waitFor(() => expect(state.broadcast).toHaveBeenCalledTimes(1));
    const [ops] = state.broadcast.mock.calls[0] as any[];
    const [name, body] = ops[0];
    expect(name).toBe("account_update");
    expect(body.owner.key_auths).toEqual([["STM_OWNER", 1], ["PUB(5Jowner)", 1]]);
    expect(body.active.key_auths).toEqual([["STM_ACTIVE", 1], ["PUB(5Jactive)", 1]]);
    expect(body.posting.key_auths).toEqual([["STM_POSTING", 1], ["PUB(5Jposting)", 1]]);
    expect(body.memo_key).toBe("PUB(5Jmemo)");
    expect(state.errors).toEqual([]);
  });

  it("drops the ticked old key from the authority it was ticked in", async () => {
    state.signerPub = "STM_OWNER";
    render(
      <Step4Confirm
        masterPassword="P5new"
        keysToRevokeByAuthority={{ owner: ["STM_OWNER"], active: [], posting: [], memo: [] }}
        onBack={vi.fn()}
        onSuccess={vi.fn()}
      />
    );
    fireEvent.click(screen.getByText("sign-with-key"));

    await waitFor(() => expect(state.broadcast).toHaveBeenCalledTimes(1));
    const body = (state.broadcast.mock.calls[0] as any[])[0][0][1];
    expect(body.owner.key_auths).toEqual([["PUB(5Jowner)", 1]]);
    expect(body.active.key_auths).toEqual([["STM_ACTIVE", 1], ["PUB(5Jactive)", 1]]);
  });

  it("lets an unknown key through when owner is delegated to an account", async () => {
    state.account.owner.account_auths = [["recovery-helper", 1]];
    state.signerPub = "STM_HELPER";
    render(
      <Step4Confirm masterPassword="P5new" keysToRevokeByAuthority={noRevoke} onBack={vi.fn()} onSuccess={vi.fn()} />
    );
    fireEvent.click(screen.getByText("sign-with-key"));

    await waitFor(() => expect(state.broadcast).toHaveBeenCalledTimes(1));
    expect(state.errors).toEqual([]);
  });

  describe("when an earlier try got through", () => {
    const PUBS = { owner: "PUB(5Jowner)", active: "PUB(5Jactive)", posting: "PUB(5Jposting)" };
    const start = async (present: (keyof typeof PUBS)[], revoke: object = {}) => {
      state.signerPub = "STM_OWNER";
      for (const name of present) state.account[name].key_auths.push([PUBS[name], 1]);
      if (present.length === 3) state.account.memo_key = "PUB(5Jmemo)";
      const keysToRevokeByAuthority = { ...noRevoke, ...revoke };
      render(
        <Step4Confirm masterPassword="P5new" {...{ keysToRevokeByAuthority }} onBack={vi.fn()} onSuccess={vi.fn()} />
      );
      fireEvent.click(screen.getByText("sign-with-key"));
      await screen.findByText("permissions.add-keys.step4.success");
    };

    it("signs nothing again", async () => {
      await start(["owner", "active", "posting"]);
      expect(state.broadcast).not.toHaveBeenCalled();
    });

    it("adds what is missing", async () => {
      await start(["owner"]);
      expect(state.broadcast).toHaveBeenCalledOnce();
      expect(state.account.active.key_auths.map(([key]: [string, number]) => key)).toContain(PUBS.active);
    });

    it("removes what was ticked since", async () => {
      await start(["owner", "active", "posting"], { posting: ["STM_POSTING"] });
      expect(state.broadcast).toHaveBeenCalledOnce();
      expect(state.account.posting.key_auths.map(([key]: [string, number]) => key)).not.toContain("STM_POSTING");
    });
  });

  describe("what the browser signs with", () => {
    const replaced = { owner: ["STM_OWNER"], active: ["PUB(5Jheld)"], posting: ["PUB(5Jold)"], memo: [] };
    const sign = async (keysToRevokeByAuthority: any, props = {}) => {
      state.signerPub = "STM_OWNER";
      render(
        <Step4Confirm
          masterPassword="P5new"
          keysToRevokeByAuthority={keysToRevokeByAuthority}
          onBack={vi.fn()}
          onSuccess={vi.fn()}
          {...props}
        />
      );
      fireEvent.click(screen.getByText("sign-with-key"));
      await waitFor(() => expect(state.broadcast).toHaveBeenCalledTimes(1));
    };
    beforeEach(() => {
      stored.user = { username: "alice", accessToken: "token", postingKey: "5Jold" };
      stored.sessionKey = stored.store.signingKey = "5Jheld";
      stored.store.activeUser = { username: "alice" };
    });

    it("is the new key once the one it holds is replaced", async () => {
      await sign(replaced);
      await waitFor(() => expect(stored.user.postingKey).toBe("5Jposting"));
      expect(stored.user.accessToken).toBe("token");
      expect(stored.sessionKey).toBe("5Jactive");
      expect(stored.store.signingKey).toBe("5Jactive");
    });

    it("leaves the key of the account that is signed in now alone", async () => {
      stored.store.activeUser = { username: "carol" };
      await sign(replaced);
      await waitFor(() => expect(stored.sessionKey).toBe("5Jactive"));
      expect(stored.store.signingKey).toBe("5Jheld");
    });

    it("stays when the old keys stay", async () => {
      await sign(noRevoke);
      await screen.findByText("permissions.add-keys.step4.success");
      expect(stored.user.postingKey).toBe("5Jold");
      expect(stored.sessionKey).toBe("5Jheld");
    });

    it("stays when the change was refused", async () => {
      state.broadcast.mockRejectedValueOnce(new Error("Missing Owner Authority"));
      await sign(replaced);
      await waitFor(() => expect(state.errors).toHaveLength(1));
      expect(stored.user.postingKey).toBe("5Jold");
    });

    it.each([
      ["the wallet failed before it signed", { code: -32603, message: "Internal JSON-RPC error." }],
      ["the user said no", { code: 4001, message: "User denied the request." }],
      ["the page may not use the wallet", { code: 4100, message: "Unauthorized to perform it." }],
      ["the chain said no", { name: "RPCError", code: -32003, message: "Not enough RC mana" }]
    ])("says at once that %s", async (_, answer) => {
      state.broadcast.mockRejectedValueOnce(answer);
      await sign(replaced);
      await waitFor(() => expect(state.errors).toHaveLength(1));
      expect(state.errors[0]).toContain(answer.message);
    });

    it("asks the account after an error that says nothing", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      state.broadcast.mockRejectedValueOnce({ code: -32603 });
      const onApplying = vi.fn();
      await sign(replaced, { onApplying });
      await vi.advanceTimersByTimeAsync(300);
      expect(state.errors).toEqual([]);
      expect(onApplying.mock.calls.at(-1)).toEqual([true]);
      // It ends here, and does not look at the account of the next one.
      await vi.advanceTimersByTimeAsync(100_000);
      vi.useRealTimers();
      expect(onApplying.mock.calls.at(-1)).toEqual([false]);
    });

    it("counts a change that arrived although a node reported an error", async () => {
      const onSuccess = vi.fn();
      const onApplying = vi.fn();
      state.broadcast.mockImplementationOnce(async ([[, op]]: any) => {
        Object.assign(state.account, op);
        throw new Error("Request timeout");
      });
      await sign(replaced, { onSuccess, onApplying, replacesPassword: true });
      await waitFor(() => expect(onSuccess).toHaveBeenCalledOnce());
      expect(state.errors).toEqual([]);
      expect(stored.user.postingKey).toBe("5Jposting");
      expect(onApplying.mock.calls).toEqual([[true], [false]]);
    });
  });
});
