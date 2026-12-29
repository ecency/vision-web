import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { onlineManager, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";

const out = vi.hoisted(() => {
  const errors: string[] = [];
  const good: string[] = [];
  /** the ones that stay until they are closed */
  const staying: string[] = [];
  const toasts = {
    error: (m: string, _: unknown, extras?: { action?: unknown }) => {
      errors.push(m);
      if (extras?.action) staying.push(m);
    },
    success: (m: string) => void good.push(m),
    info: (m: string, _: unknown, extras?: { action?: unknown }) => {
      good.push(m);
      if (extras?.action) staying.push(m);
    }
  };
  return { errors, good, staying, toasts };
});
vi.mock("@ecency/sdk", async () => await vi.importActual("@ecency/sdk"));
const key = vi.hoisted(() => ({ onDerived: () => {} }));
vi.mock("@ecency/sdk/wallets", async () => {
  const actual = await vi.importActual<any>("@ecency/sdk/wallets");
  return {
    ...actual,
    detectHiveKeyDerivation: async (...args: unknown[]) => {
      const kind = await actual.detectHiveKeyDerivation(...args);
      key.onDerived();
      return kind;
    }
  };
});
vi.mock(
  "@/core/hooks/use-active-account",
  async () => await vi.importActual("@/core/hooks/use-active-account")
);
vi.mock("@/utils", async () => await vi.importActual("@/utils"));
vi.mock("next/navigation", () => ({ usePathname: () => "/hot" }));
vi.mock("@/features/shared", () => out.toasts);
vi.mock("@/features/shared/feedback", () => out.toasts);
vi.mock("@/features/wallet", async () => ({
  useDownloadKeys: (await vi.importActual<any>("@/features/wallet/hooks/use-download-keys"))
    .useDownloadKeys
}));

import i18next from "i18next";
import { getAccountFullQueryOptions } from "@ecency/sdk";
import { useGlobalStore } from "@/core/global-store";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { getQueryClient, QueryIdentifiers } from "@/core/react-query";
import { PasswordNotice } from "@/features/password-notice/password-notice";
import {
  changeKeys,
  Step4Confirm
} from "@/app/(dynamicPages)/profile/[username]/permissions/_components/add-keys-steps/step-4-confirm";
import { ManageKeysDialog } from "@/app/(dynamicPages)/profile/[username]/permissions/_components/manage-keys-dialog";
import { getUser } from "@/utils/user-token";
import { makeHiveNode, type HiveNode } from "./hive-node";

const OLD = "P5Jold-password-of-alice";
const DONE = "permissions.new-password.done-title";
let node: HiveNode;
let files: Blob[];

const signIn = (loginType = "privateKey") => {
  useGlobalStore.getState().addUser({
    username: "alice",
    accessToken: "tok",
    refreshToken: "ref",
    expiresIn: 604800,
    tokenObtainedAt: Date.now(),
    postingKey: node.keysOf("alice", OLD).posting,
    loginType
  } as never);
  act(() => useGlobalStore.getState().setActiveUser("alice"));
};
const show = (children: React.ReactNode) =>
  render(<QueryClientProvider client={getQueryClient()}>{children}</QueryClientProvider>);
const dialog = (mode?: "password", onHide = vi.fn()) =>
  show(<ManageKeysDialog show={true} initialMode={mode} onHide={onHide} />);

const button = (key: string) => screen.getByText(key).closest("button")!;
const shownPassword = () => screen.getByText(/^P5[1-9A-HJ-NP-Za-km-z]{40,}$/).textContent!;
const keyField = () =>
  document.querySelector<HTMLInputElement>(".key-or-hot input[type=password]")!;
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

const saveIt = async () => {
  await waitFor(() => shownPassword());
  const password = shownPassword();
  fireEvent.click(screen.getByLabelText("permissions.new-password.saved"));
  await waitFor(() => expect(button("g.continue").disabled).toBe(false));
  fireEvent.click(button("g.continue"));
  return password;
};
const sign = (key: string) => {
  fireEvent.change(keyField(), { target: { value: key } });
  fireEvent.click(button("key-or-hot.sign"));
};
/** From when the key was typed until a node is asked for the account. */
const isAccountRead = () => {
  const { length } = node.sent;
  return waitFor(() =>
    expect(node.sent.slice(length).join()).toContain("condenser_api.get_accounts")
  );
};
const ownerKeys = () => node.accounts.alice.owner.key_auths.map(([key]: [string]) => key);
const isChangedTo = (password: string) =>
  ownerKeys().join() === node.keysOf("alice", password).ownerPubkey;

describe("a new password, against a node that checks signatures", () => {
  beforeEach(async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    localStorage.clear();
    out.errors.length = out.good.length = out.staying.length = 0;
    files = [];
    (globalThis as any).clientQueryClient = undefined;
    node = await makeHiveNode();
    node.add("alice", OLD);
    URL.createObjectURL = (blob) => `blob:${files.push(blob as Blob)}`;
    URL.revokeObjectURL = () => {};
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  });
  afterEach(async () => {
    cleanup();
    act(() => useGlobalStore.getState().setActiveUser(null));
    // The next change of the account waits for one that is left open.
    await vi.advanceTimersByTimeAsync(130_000);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const badGateway = () => new Response("<html>502</html>", { status: 502 });
  const answers = (answer: object) => {
    const { id } = JSON.parse(node.sent.at(-1)!);
    return new Response(JSON.stringify({ jsonrpc: "2.0", id, ...answer }), {
      headers: { "Content-Type": "application/json" }
    });
  };
  /** One node passes the change on and fails, the next one refuses it: it looks refused, and is not. */
  const looksRefused = (ms = 6_000) => {
    node.plan.push((take) => {
      setTimeout(take, ms);
      return badGateway();
    });
    node.plan.push(() => {
      const { id } = JSON.parse(node.sent.filter((body) => body.includes("broadcast")).at(-1)!);
      const error = { code: -32003, message: "words of one node" };
      return new Response(JSON.stringify({ jsonrpc: "2.0", id, error }));
    });
  };

  /** The phone sleeps once the change is on its way to be signed. */
  const sleepBeforeSigning = (ms: number) => {
    const { fetch } = globalThis;
    const sleep = { isOver: false };
    vi.stubGlobal("fetch", async (url: string, init: { body: string }) => {
      if (!sleep.isOver && init.body.includes("get_block_header")) {
        sleep.isOver = true;
        vi.setSystemTime(Date.now() + ms);
        throw new TypeError("Load failed");
      }
      return fetch(url, init as never);
    });
    return sleep;
  };
  /** The first node passes the change on and its answer is lost, the others fail. */
  const landsAfter = (ms: number) => {
    node.plan.push((take) => {
      setTimeout(take, ms);
      throw new TypeError("Failed to fetch");
    });
    for (let i = 0; i < 80; i++) node.plan.push(badGateway);
  };

  /** Every node keeps its answer back. The first one passes the change on as long as the chain, whose
   * clock is behind the one of this device, takes it. */
  const nobodyAnswers = (msLater: number, msBehind: number) => {
    const { fetch } = globalThis;
    let signal: AbortSignal;
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const timer = new AbortController();
      setTimeout(() => timer.abort(new DOMException("The operation timed out.", "TimeoutError")), ms);
      return timer.signal;
    });
    vi.stubGlobal("fetch", (url: string, init: { signal: AbortSignal }) => {
      signal = init.signal;
      return fetch(url, init as never);
    });
    const hang = () => {
      const { signal: mine } = { signal };
      return new Promise<Response>((_, fail) => mine.addEventListener("abort", () => fail(mine.reason)));
    };
    node.plan.push((take) => {
      const end = Date.parse(`${node.broadcasts.at(-1).expiration}Z`);
      setTimeout(() => Date.now() - msBehind <= end && take(), msLater);
      return hang();
    });
    for (let i = 0; i < 80; i++) node.plan.push(hang);
  };

  /** Signs in with MetaMask. It answers when `answer` is called, if ever. */
  const withMetaMask = () => {
    signIn("metamask");
    const wallet = { answer: async () => {} };
    const request = ({ params }: any) =>
      new Promise((resolve) => {
        wallet.answer = async () => {
          const { HiveTxTransaction, PrivateKey } = await vi.importActual<any>("@ecency/sdk");
          const asked = JSON.parse(params.request.params.transaction);
          const operations = asked.operations.map(({ type, value }: any) => [
            type.replace("_operation", ""),
            value
          ]);
          const tx = new HiveTxTransaction({
            transaction: { ...asked, operations, signatures: [] }
          });
          tx.sign(PrivateKey.fromString(node.keysOf("alice", OLD).owner));
          resolve({ signatures: tx.transaction.signatures });
        };
      });
    vi.stubGlobal("ethereum", { request });
    return wallet;
  };
  const askMetaMask = () => fireEvent.click(document.querySelector(".key-or-hot button")!);

  it("is on the chain as it was saved, leaves the browser nowhere, and the session goes on", async () => {
    signIn();
    show(<PasswordNotice>announcements</PasswordNotice>);
    fireEvent.click(await screen.findByText("password-notice.create", {}, { timeout: 5000 }));
    const password = await saveIt();
    sign(OLD);
    await screen.findByText(DONE, {}, { timeout: 5000 });
    expect(shownPassword()).toBe(password);
    expect(out.errors).toEqual([]);

    const now = node.keysOf("alice", password);
    expect(node.accounts.alice).toMatchObject({
      owner: { weight_threshold: 1, account_auths: [], key_auths: [[now.ownerPubkey, 1]] },
      active: { weight_threshold: 1, account_auths: [], key_auths: [[now.activePubkey, 1]] },
      posting: {
        weight_threshold: 1,
        account_auths: [["ecency.app", 1]],
        key_auths: [[now.postingPubkey, 1]]
      },
      memo_key: now.memoPubkey
    });
    expect(files).toHaveLength(1);
    expect(getUser("alice")!.postingKey).toBe(now.posting);

    const left = node.sent.join() + Object.values(localStorage).join();
    for (const secret of [password, now.owner, now.active, now.memo, OLD]) {
      expect(left).not.toContain(secret);
    }
    // The notice does not come back for the password that was just made.
    expect(getQueryClient().getQueryData([QueryIdentifiers.FIRST_PASSWORD, "alice"])).toBe(false);
    fireEvent.click(button("g.close"));
    await wait(100);
    expect(screen.queryByText("password-notice.title")).toBeNull();
  });

  it("is not set any more once the dialog is left", async () => {
    signIn();
    node.slow = 2000;
    const page = dialog("password");
    await wait(2500);
    await saveIt();
    sign(OLD);
    await wait(500);
    page.unmount();
    await wait(5000);
    expect(node.broadcasts).toHaveLength(0);
    expect(isChangedTo(OLD)).toBe(true);
    // The file with the password is there already.
    expect(out.errors).toEqual(["permissions.new-password.left-failed"]);
    expect(out.staying).toEqual(out.errors);
  });

  it("tells so also when the dialog was left before the typed password was looked at", async () => {
    signIn();
    const page = dialog("password");
    await saveIt();
    // By then the keys are read anew first.
    await wait(70_000);
    node.slow = 5_000;
    sign(OLD);
    await wait(1_000);
    page.unmount();
    await wait(20_000);
    expect(node.broadcasts).toHaveLength(0);
    expect(out.staying).toEqual(["permissions.new-password.left-failed"]);
  });

  it("tells to keep both passwords when something breaks after the dialog was left", async () => {
    signIn();
    const page = dialog("password");
    await saveIt();
    node.plan.push(async (take) => {
      await new Promise((resolve) => setTimeout(resolve, 3_000));
      take();
      const { alice } = node.accounts;
      node.accounts.alice = { ...alice, owner: undefined };
      return badGateway();
    });
    sign(OLD);
    await waitFor(() => expect(node.broadcasts).toHaveLength(1));
    page.unmount();
    await wait(30_000);
    expect(out.staying).toEqual(["permissions.new-password.left-unclear"]);
  });

  it("is not set either when the step is left while the key is looked at", async () => {
    signIn();
    const onHide = vi.fn();
    dialog("password", onHide);
    await saveIt();
    sign(OLD);
    fireEvent.click(button("g.back"));
    await wait(5000);
    expect(node.broadcasts).toHaveLength(0);
    // The same password may go on from here.
    expect(out.errors).toEqual([]);
    fireEvent.click(screen.getByLabelText("g.close"));
    expect(onHide).toHaveBeenCalled();
  });

  it("has nothing said against it when it goes on after a step back", async () => {
    signIn();
    dialog("password");
    const password = await saveIt();
    sign(OLD);
    fireEvent.click(button("g.back"));
    await wait(5_000);
    expect(await saveIt()).toBe(password);
    sign(OLD);
    await screen.findByText(DONE, {}, { timeout: 5000 });
    expect(isChangedTo(password)).toBe(true);
    expect(out.errors).toEqual([]);
  });

  describe("left again after a try that got through and was said to be refused", () => {
    const nextTry = async (isStepOpenedAnew = false) => {
      signIn();
      const page = dialog("password");
      const password = await saveIt();
      looksRefused();
      sign(OLD);
      await wait(10_000);
      expect(isChangedTo(password)).toBe(true);
      if (isStepOpenedAnew) {
        fireEvent.click(button("g.back"));
        expect(await saveIt()).toBe(password);
      }
      node.slow = 4_000;
      sign(OLD);
      return page;
    };

    it.each([
      ["the typed key", 0],
      ["the account", 1_000]
    ])("is found while %s is looked at", async (_, ms) => {
      const page = await nextTry();
      if (ms) await wait(ms);
      page.unmount();
      await wait(15_000);
      expect(out.good).toEqual(["permissions.new-password.done-saved"]);
      expect(out.errors.splice(0)).toEqual(["words of one node"]);
      // It says which password works, and nothing else does.
      expect(out.staying).toEqual(out.good);
    });

    it("is found also from a step that was opened anew", async () => {
      const page = await nextTry(true);
      page.unmount();
      await wait(15_000);
      expect(out.good).toEqual(["permissions.new-password.done-saved"]);
      expect(out.staying).toEqual(out.good);
    });

    it("has nothing said against it after a step back", async () => {
      await nextTry();
      fireEvent.click(button("g.back"));
      node.offline = true;
      await wait(60_000);
      expect(out.staying).toEqual([]);
      expect(out.good).toEqual([]);
    });

    it("tells to keep both passwords when the account can not be read", async () => {
      const page = await nextTry();
      page.unmount();
      node.offline = true;
      await wait(60_000);
      expect(out.staying).toEqual(["permissions.new-password.left-unclear"]);
      expect(out.good).toEqual([]);
    });
  });

  it.each([
    ["may still work", 5_000, false, "left-unclear"],
    ["does not work", 100_000, false, "left-failed"],
    ["may still work, when nobody can be asked", 100_000, true, "left-unclear"]
  ])("tells that the saved password %s, by the time that passed", async (_, ms, isOffline, outcome) => {
    signIn();
    const page = dialog("password");
    const password = await saveIt();
    looksRefused(200_000);
    sign(OLD);
    await wait(ms);
    expect(out.errors).toEqual(["words of one node"]);
    node.slow = 2_000;
    sign(OLD);
    page.unmount();
    // The typed key is looked at first.
    await wait(3_000);
    node.offline = isOffline;
    await wait(60_000);
    // Both of the first try.
    expect(node.broadcasts).toHaveLength(2);
    expect(isChangedTo(password)).toBe(false);
    expect(out.staying).toEqual([`permissions.new-password.${outcome}`]);
  });

  describe("when a wallet refuses the next try", () => {
    /** A request of the wallet that is refused when the test says so. */
    const refusable = () => {
      let refuse = () => {};
      const request = () =>
        new Promise((_, reject) => (refuse = () => reject({ code: 4001, message: "User rejected the request." })));
      vi.stubGlobal("ethereum", { request });
      return () => refuse();
    };
    const refuseNextTry = async (msOfFirst: number, msBetween = 0, msAsleep = 0, msOffline = 0) => {
      const wallet = withMetaMask();
      const page = dialog("password");
      const password = await saveIt();
      if (msAsleep) sleepBeforeSigning(msAsleep);
      looksRefused(msOfFirst);
      askMetaMask();
      await wait(2_000);
      await act(() => wallet.answer());
      await wait(3_000);
      expect(out.errors.splice(0)).toEqual(["words of one node"]);
      await wait(msBetween);
      const refuse = refusable();
      askMetaMask();
      await wait(2_000);
      page.unmount();
      await wait(msOffline);
      if (msOffline) node.offline = true;
      refuse();
      await wait(3_000);
      return password;
    };

    it.each([
      ["", 0],
      [", signed after a sleep", 100_000]
    ])("tells somebody who left to keep both passwords while the one before%s can still come", async (_, msAsleep) => {
      const password = await refuseNextTry(20_000, 0, msAsleep);
      expect(out.staying).toEqual(["permissions.new-password.left-unclear"]);
      await wait(20_000);
      expect(isChangedTo(password)).toBe(true);
    });

    it("tells somebody who left to keep both passwords when nobody can say what became of the one before", async () => {
      const password = await refuseNextTry(45_000, 40_000, 0, 55_000);
      expect(out.staying).toEqual(["permissions.new-password.left-unclear"]);
      expect(isChangedTo(password)).toBe(true);
    });

    it.each([
      ["says that it failed", "left-failed"],
      ["does not when the account has the new owner key alone", "left-unclear"]
    ])("and there was none before, %s", async (_, message) => {
      withMetaMask();
      const refuse = refusable();
      const page = dialog("password");
      const password = await saveIt();
      askMetaMask();
      await wait(2_000);
      page.unmount();
      const { ownerPubkey } = node.keysOf("alice", password);
      if (message === "left-unclear") node.accounts.alice.owner.key_auths.push([ownerPubkey, 1]);
      refuse();
      await wait(5_000);
      expect(out.staying).toEqual([`permissions.new-password.${message}`]);
    });

    it("says that it failed when that one can not come any more", async () => {
      await refuseNextTry(400_000, 100_000);
      expect(out.staying).toEqual(["permissions.new-password.left-failed"]);
    });
  });

  it("is not said to be open when it was never signed", async () => {
    signIn();
    const page = dialog("password");
    await saveIt();
    sign(node.keysOf("alice", OLD).posting);
    await wait(2_000);
    expect(out.errors).toEqual(["permissions.keys.error-key-authority"]);
    sign(OLD);
    page.unmount();
    node.offline = true;
    await wait(60_000);
    expect(node.broadcasts).toHaveLength(0);
    expect(out.staying).toEqual(["permissions.new-password.left-failed"]);
  });

  it("is waited for when the page slept before it was signed", async () => {
    signIn();
    dialog("password");
    const password = await saveIt();
    const long: (() => void)[] = [];
    const { setTimeout: later, fetch } = globalThis;
    vi.spyOn(globalThis, "setTimeout").mockImplementation(((run: () => void, ms: number) => {
      if (ms >= 60_000) long.push(run);
      return later(run, ms);
    }) as never);
    let hasSlept = false;
    vi.stubGlobal("fetch", async (url: string, init: { body: string }) => {
      if (hasSlept || !init.body.includes("get_block_header")) return fetch(url, init as never);
      hasSlept = true;
      // A locked phone: the clock goes on, and what was due meanwhile comes at once afterwards.
      vi.setSystemTime(Date.now() + 300_000);
      long.splice(0).forEach((run) => run());
      throw new TypeError("Load failed");
    });
    node.plan.push(async (take) => {
      await new Promise((resolve) => setTimeout(resolve, 3_000));
      const { id } = JSON.parse(node.sent.filter((body) => body.includes("broadcast")).at(-1)!);
      return new Response(JSON.stringify({ jsonrpc: "2.0", id, ...take() }));
    });
    sign(OLD);
    await wait(2_000);
    expect(hasSlept).toBe(true);
    expect(out.errors).toEqual([]);
    await wait(5_000);
    expect(isChangedTo(password)).toBe(true);
    await screen.findByText(DONE);
  });

  it("is not set twice when an earlier try got through after all", async () => {
    signIn();
    dialog("password");
    const password = await saveIt();
    node.add("alice", password);
    sign(OLD);
    await screen.findByText(DONE, {}, { timeout: 5000 });
    expect(node.broadcasts).toHaveLength(0);
  });

  it.each(["active", "posting", "memo"])("is not said to work when the %s key is another one", async (other) => {
    signIn();
    dialog("password");
    const password = await saveIt();
    const keys = (authority: string) => node.keysOf("alice", authority === other ? "P5other" : password);
    const { alice } = node.accounts;
    alice.owner.key_auths = [[keys("owner").ownerPubkey, 1]];
    alice.active.key_auths = [[keys("active").activePubkey, 1]];
    alice.posting.key_auths = [[keys("posting").postingPubkey, 1]];
    alice.memo_key = keys("memo").memoPubkey;
    sign(OLD);
    await wait(5_000);
    expect(screen.queryByText(DONE)).toBeNull();
    expect(node.broadcasts).toHaveLength(0);
  });

  it("is not said to be done by a node that only knows of it, when its owner key was there before", async () => {
    signIn();
    const password = "P5the-password-of-an-earlier-try";
    const now = node.keysOf("alice", password);
    const { alice } = node.accounts;
    const ticked = alice.active.key_auths[0][0];
    alice.owner.key_auths.push([now.ownerPubkey, 1]);
    alice.active.key_auths.push([now.activePubkey, 1]);
    alice.posting.key_auths.push([now.postingPubkey, 1]);
    alice.memo_key = now.memoPubkey;
    const onSuccess = vi.fn();
    show(
      <Step4Confirm
        masterPassword={password}
        keysToRevokeByAuthority={{ owner: [], active: [ticked], posting: [], memo: [] }}
        onBack={() => {}}
        onSuccess={onSuccess}
      />
    );
    await waitFor(() => keyField());
    const error = { code: -32003, message: "Assert Exception: Duplicate transaction check failed" };
    node.plan.push(badGateway, () => answers({ error }));
    sign(OLD);
    await wait(110_000);
    expect(out).toMatchObject({ errors: [], good: [] });
    expect(onSuccess).not.toHaveBeenCalled();
    screen.getByText("permissions.add-keys.step4.unclear-title");
  });

  describe("when the account has only the owner key of the new password", () => {
    const begin = async () => {
      signIn();
      const page = dialog("password");
      const { ownerPubkey } = node.keysOf("alice", await saveIt());
      node.accounts.alice.owner.key_auths.push([ownerPubkey, 1]);
      return page;
    };

    it("is not said to work everywhere", async () => {
      await begin();
      sign(OLD);
      await wait(5_000);
      expect(screen.queryByText(DONE)).toBeNull();
      expect(out).toMatchObject({ errors: ["permissions.new-password.keys-changed"], good: [] });
      expect(node.broadcasts).toHaveLength(0);
    });

    it("tells somebody who left to keep both passwords", async () => {
      const page = await begin();
      node.slow = 2_000;
      sign(OLD);
      await wait(1_000);
      page.unmount();
      await wait(5_000);
      expect(out).toMatchObject({ staying: ["permissions.new-password.left-unclear"], good: [] });
    });
  });

  it("is not signed when the dialog fades out while the account is read", async () => {
    signIn();
    const page = dialog("password");
    await saveIt();
    node.slow = 1_000;
    sign(OLD);
    await isAccountRead();
    await wait(900);
    page.rerender(
      <QueryClientProvider client={getQueryClient()}>
        <ManageKeysDialog show={false} initialMode="password" onHide={vi.fn()} />
      </QueryClientProvider>
    );
    await wait(150);
    expect(node.broadcasts).toHaveLength(0);
    await wait(5_000);
    expect(node.broadcasts).toHaveLength(0);
    expect(out.staying).toEqual(["permissions.new-password.left-failed"]);
  });

  it("looks at the account also when the clock was set back since the page was opened", async () => {
    vi.setSystemTime(Date.now() + 300_000);
    signIn();
    dialog("password");
    const password = await saveIt();
    vi.setSystemTime(Date.now() - 300_000);
    sign(OLD);
    await screen.findByText(DONE, {}, { timeout: 5000 });
    expect(isChangedTo(password)).toBe(true);
  });

  it("tells how it ended to somebody who left while the change was on its way", async () => {
    const t = vi.spyOn(i18next, "t");
    signIn();
    const page = dialog("password");
    const password = await saveIt();
    node.plan.push(async (take) => {
      take();
      await new Promise((resolve) => setTimeout(resolve, 3000));
      throw new TypeError("Failed to fetch");
    });
    sign(OLD);
    await waitFor(() => expect(node.broadcasts).toHaveLength(1));
    page.unmount();
    await wait(30_000);
    // Another password, or another account, may be on the screen by now: it says which one works.
    expect(out.good).toEqual(["permissions.new-password.done-saved"]);
    expect(t).toHaveBeenCalledWith("permissions.new-password.done-saved", { username: "alice" });
    expect(isChangedTo(password)).toBe(true);
  });

  it("can not be swapped for another one while the account is being read", async () => {
    signIn();
    node.slow = 2000;
    const onHide = vi.fn();
    dialog("password", onHide);
    await wait(2500);
    await saveIt();
    sign(OLD);
    await waitFor(() => screen.getByText("permissions.add-keys.step4.applying"));
    fireEvent.click(screen.getByLabelText("g.close"));
    expect(onHide).not.toHaveBeenCalled();
  });

  describe("when no clear answer comes", () => {
    const lost = () => new TypeError("Failed to fetch");
    const start = async (onHide?: () => void) => {
      signIn();
      dialog("password", onHide as never);
      const password = await saveIt();
      return password;
    };
    const startPage = async () => {
      signIn();
      const page = dialog("password");
      await saveIt();
      return page;
    };

    it("finds out when the connection was away for a while", async () => {
      const password = await start();
      node.plan.push((take) => {
        take();
        node.offline = true;
        setTimeout(() => (node.offline = false), 40_000);
        throw lost();
      });
      sign(OLD);
      await wait(30_000);
      expect(out.errors).toEqual([]);
      await wait(20_000);
      await screen.findByText(DONE);
      expect(isChangedTo(password)).toBe(true);
    });

    it("finds out when the nodes fail and the change gets into a later block", async () => {
      const onHide = vi.fn();
      const password = await start(onHide);
      node.plan.push((take) => {
        setTimeout(take, 25_000);
        return badGateway();
      });
      for (let i = 0; i < 20; i++) node.plan.push(badGateway);
      sign(OLD);
      // The SDK looks for the change itself at first.
      await wait(20_000);
      expect(out.errors).toEqual([]);
      screen.getByText("permissions.add-keys.step4.checking");
      fireEvent.click(screen.getByLabelText("g.close"));
      expect(onHide).not.toHaveBeenCalled();
      await wait(20_000);
      await screen.findByText(DONE);
      expect(isChangedTo(password)).toBe(true);
      fireEvent.click(screen.getByLabelText("g.close"));
      expect(onHide).toHaveBeenCalledOnce();
    });

    it.each([
      ["whose clock is ahead", "transaction expiration exception"],
      ["that is behind", "transaction tapos exception:trx.ref_block_prefix"],
      ["that is busy", "Unable to acquire WRITE lock"],
      ["that is not made for it", "Could not find method broadcast_transaction"]
    ])("does not believe a node %s, after one that may have it", async (_, message) => {
      const password = await start();
      node.plan.push((take) => {
        setTimeout(take, 20_000);
        return badGateway();
      });
      node.plan.push(() =>
        answers({ error: { code: -32003, message: `Assert Exception: ${message}` } })
      );
      sign(OLD);
      await wait(30_000);
      await screen.findByText(DONE);
      expect(out.errors).toEqual([]);
      expect(isChangedTo(password)).toBe(true);
    });

    it("says that it failed only when the change can not come any more", async () => {
      await start();
      for (let i = 0; i < 20; i++) node.plan.push(badGateway);
      sign(OLD);
      await wait(60_000);
      expect(out.errors).toEqual([]);
      await wait(35_000);
      expect(out.errors).toEqual(["permissions.add-keys.step4.not-changed"]);
      // The form is back, with what was typed.
      expect(keyField().value).toBe(OLD);
      expect(isChangedTo(OLD)).toBe(true);
    });

    it.each<[string, object, string]>([
      [
        "expired",
        { result: { id: "ab".repeat(20), block_num: 5, trx_num: -1, expired: true } },
        "permissions.new-password.confirm-title"
      ],
      [
        "is waiting for a block",
        {
          error: { code: -32003, message: "Assert Exception: Duplicate transaction check failed" }
        },
        // The chain knows it, so an account without it is no proof.
        "permissions.add-keys.step4.unclear-title"
      ]
    ])("does not take the answer that the change %s for a change", async (_, answer, ending) => {
      await start();
      for (let i = 0; i < 20; i++) node.plan.push(() => answers(answer));
      sign(OLD);
      await wait(10_000);
      expect(screen.queryByText(DONE)).toBeNull();
      await wait(90_000);
      expect(screen.queryByText(DONE)).toBeNull();
      screen.getByText(ending);
      expect(out.errors).toEqual(
        ending.includes("unclear") ? [] : ["permissions.add-keys.step4.not-changed"]
      );
      expect(out.good).toEqual([]);
      expect(isChangedTo(OLD)).toBe(true);
    });

    it("is signed once, whatever is clicked before it is known", async () => {
      await start();
      for (let i = 0; i < 20; i++) node.plan.push(badGateway);
      // Clicked while the key was derived, it comes when the first one has begun and before that shows.
      key.onDerived = async () => {
        key.onDerived = () => {};
        for (let i = 0; i < 40; i++) await Promise.resolve();
        button("key-or-hot.sign").click();
      };
      sign(OLD);
      await wait(100_000);
      node.plan.length = 0;
      await wait(100_000);
      expect(out.errors).toEqual(["permissions.add-keys.step4.not-changed"]);
      expect(isChangedTo(OLD)).toBe(true);
      expect(new Set(node.broadcasts.map((tx) => tx.signatures[0])).size).toBe(1);
    });

    it("does not say that the old password works when other keys came meanwhile", async () => {
      await start();
      for (let i = 0; i < 20; i++) node.plan.push(badGateway);
      sign(OLD);
      await wait(10_000);
      const other = node.keysOf("alice", "P5other").ownerPubkey;
      node.accounts.alice.owner.key_auths = [[other, 1]];
      await wait(90_000);
      expect(out.errors).toEqual(["permissions.new-password.keys-changed"]);
      // Asked about also when it is the only one.
      fireEvent.click(button("g.back"));
      await screen.findByText(other);
    });

    it("tells about a key that somebody added meanwhile", async () => {
      await start();
      for (let i = 0; i < 20; i++) node.plan.push(badGateway);
      sign(OLD);
      await wait(10_000);
      node.accounts.alice.active.key_auths.push([node.keysOf("alice", "P5other").activePubkey, 1]);
      await wait(90_000);
      expect(out.errors).toEqual(["permissions.new-password.keys-changed"]);
    });

    it("waits as long also when the page slept before it was signed", async () => {
      const password = await start();
      const sleep = sleepBeforeSigning(300_000);
      landsAfter(50_000);
      sign(OLD);
      await wait(40_000);
      expect(sleep.isOver).toBe(true);
      expect(out.errors).toEqual([]);
      const other = vi.fn();
      await changeKeys("alice", other);
      expect(other).not.toHaveBeenCalled();
      expect(out.errors.splice(0)).toEqual(["permissions.add-keys.step4.earlier-open"]);
      await wait(15_000);
      await screen.findByText(DONE);
      expect(isChangedTo(password)).toBe(true);
    });

    it.each([
      ["somebody who is there", false],
      ["somebody who left", true]
    ])("tells %s nothing too early when it slept for a minute only", async (_, isLeft) => {
      const page = await startPage();
      const sleep = sleepBeforeSigning(60_000);
      landsAfter(55_000);
      sign(OLD);
      await wait(3_000);
      expect(sleep.isOver).toBe(true);
      if (isLeft) page.unmount();
      await wait(47_000);
      expect(out.errors).toEqual([]);
      expect(isChangedTo(OLD)).toBe(true);
      await wait(20_000);
      expect(out.errors).toEqual([]);
      expect(isChangedTo(OLD)).toBe(false);
      if (isLeft) expect(out.staying).toEqual(["permissions.new-password.done-saved"]);
      else await screen.findByText(DONE);
    });

    it.each([
      ["who is there", false],
      ["who left", true]
    ])("tells somebody %s nothing too early when no node answers and the clock is ahead", async (_, isLeft) => {
      signIn();
      const page = dialog("password");
      const password = await saveIt();
      const sleep = sleepBeforeSigning(60_000);
      nobodyAnswers(75_000, 25_000);
      sign(OLD);
      await wait(5_000);
      expect(sleep.isOver).toBe(true);
      if (isLeft) page.unmount();
      await wait(100_000);
      expect(isChangedTo(password)).toBe(true);
      expect(out.errors).toEqual([]);
      if (isLeft) expect(out.staying).toEqual(["permissions.new-password.done-saved"]);
      else await screen.findByText(DONE);
    });

    it("tells nothing too early when it slept before MetaMask was asked", async () => {
      const wallet = withMetaMask();
      const page = dialog("password");
      const password = await saveIt();
      const sleep = sleepBeforeSigning(75_000);
      landsAfter(25_000);
      askMetaMask();
      await wait(4_000);
      expect(sleep.isOver).toBe(true);
      await act(() => wallet.answer());
      await wait(1_000);
      page.unmount();
      await wait(50_000);
      expect(isChangedTo(password)).toBe(true);
      expect(out.errors).toEqual([]);
      expect(out.staying).toEqual(["permissions.new-password.done-saved"]);
    });

    it("is done when the chain took it and another change came right after", async () => {
      await start();
      node.plan.push((take) => {
        const answer = take();
        node.accounts.alice.memo_key = node.keysOf("alice", "P5other").memoPubkey;
        return answers(answer);
      });
      sign(OLD);
      await wait(5_000);
      await screen.findByText(DONE);
      expect(out.errors).toEqual([]);
    });

    it("tells somebody who left to keep both passwords when another change came after a lost answer", async () => {
      const page = await startPage();
      node.plan.push(async (take) => {
        await new Promise((resolve) => setTimeout(resolve, 3_000));
        take();
        node.accounts.alice.memo_key = node.keysOf("alice", "P5other").memoPubkey;
        node.landed.length = 0;
        throw lost();
      });
      for (let i = 0; i < 40; i++) node.plan.push(badGateway);
      sign(OLD);
      await wait(1_000);
      expect(node.broadcasts).toHaveLength(1);
      page.unmount();
      await wait(120_000);
      expect(out.staying).toEqual(["permissions.new-password.left-unclear"]);
    });

    it("waits as long as a signed change can still come", async () => {
      const password = await start();
      node.plan.push((take) => {
        setTimeout(take, 80_000);
        throw lost();
      });
      for (let i = 0; i < 20; i++) node.plan.push(badGateway);
      sign(OLD);
      await wait(88_000);
      await screen.findByText(DONE);
      expect(out.errors).toEqual([]);
      expect(isChangedTo(password)).toBe(true);
    });

    const refusal = {
      error: { code: -32003, message: "Assert Exception: Missing Owner Authority alice" }
    };
    it("does not hold the dialog for a wallet that never answers", async () => {
      const onHide = vi.fn();
      withMetaMask();
      dialog("password", onHide);
      await saveIt();
      askMetaMask();
      await wait(80_000);
      expect(out.errors).toEqual([]);
      fireEvent.click(screen.getByLabelText("g.close"));
      expect(onHide).not.toHaveBeenCalled();
      await wait(15_000);
      expect(out.errors).toEqual(["permissions.add-keys.step4.not-changed"]);
      fireEvent.click(screen.getByLabelText("g.close"));
      expect(onHide).toHaveBeenCalled();
    });

    // This node takes it at any time, as one does whose clock is behind that of the device.
    it("sends nothing that a wallet signs after its time", async () => {
      const wallet = withMetaMask();
      dialog("password");
      const password = await saveIt();
      askMetaMask();
      await wait(100_000);
      expect(out.errors).toEqual(["permissions.add-keys.step4.not-changed"]);
      await act(() => wallet.answer());
      await wait(5_000);
      expect(node.broadcasts).toHaveLength(0);
      expect(isChangedTo(password)).toBe(false);
    });

    it("sends nothing that a wallet signed while the page slept", async () => {
      const wallet = withMetaMask();
      dialog("password");
      const password = await saveIt();
      askMetaMask();
      await wait(5_000);
      // The answer is there before anything that was due meanwhile.
      vi.setSystemTime(Date.now() + 300_000);
      await act(() => wallet.answer());
      await wait(5_000);
      expect(node.broadcasts).toHaveLength(0);
      expect(isChangedTo(password)).toBe(false);
      expect(out.errors).toEqual(["permissions.add-keys.step4.not-changed"]);
    });

    it("tells somebody who left that it was refused, not why", async () => {
      const page = await startPage();
      node.plan.push(async () => {
        await new Promise((resolve) => setTimeout(resolve, 3_000));
        return answers(refusal);
      });
      sign(OLD);
      await wait(1_000);
      expect(node.broadcasts).toHaveLength(1);
      page.unmount();
      await wait(10_000);
      expect(out.errors).toEqual([]);
      await wait(90_000);
      expect(out.errors).toEqual(["permissions.new-password.left-failed"]);
    });

    it("tells somebody who left that it is done, although one node refused it", async () => {
      const page = await startPage();
      node.plan.push((take) => {
        setTimeout(take, 6_000);
        return badGateway();
      });
      node.plan.push(async () => {
        await new Promise((resolve) => setTimeout(resolve, 2_000));
        return answers(refusal);
      });
      sign(OLD);
      await wait(1_000);
      expect(node.broadcasts).toHaveLength(2);
      page.unmount();
      await wait(10_000);
      expect(out.errors).toEqual([]);
      expect(out.staying).toEqual(["permissions.new-password.done-saved"]);
    });

    it("believes the account, not a refusal of what was done already", async () => {
      const password = await start();
      node.plan.push((take) => {
        take();
        return answers(refusal);
      });
      sign(OLD);
      await screen.findByText(DONE, {}, { timeout: 5000 });
      expect(out.errors).toEqual([]);
      expect(isChangedTo(password)).toBe(true);
    });

    it("says that it was refused also when the account can not be read then", async () => {
      await start();
      node.plan.push(() => {
        node.offline = true;
        return answers(refusal);
      });
      sign(OLD);
      await wait(60_000);
      expect(out.errors).toEqual(["chain-error.missing-owner-authority"]);
      expect(keyField().value).toBe(OLD);
    });

    it("tells somebody who left to keep both passwords", async () => {
      const t = vi.spyOn(i18next, "t");
      signIn();
      const page = dialog("password");
      await saveIt();
      node.plan.push(() => {
        node.offline = true;
        throw lost();
      });
      sign(OLD);
      await waitFor(() => screen.getByText("permissions.add-keys.step4.applying"));
      page.unmount();
      await wait(120_000);
      expect(out.errors).toEqual(["permissions.new-password.left-unclear"]);
      expect(t).toHaveBeenCalledWith("permissions.new-password.left-unclear", {
        username: "alice"
      });
    });

    it("tells it also to somebody who leaves after asking again", async () => {
      signIn();
      const page = dialog("password");
      await saveIt();
      node.plan.push(() => {
        node.offline = true;
        throw lost();
      });
      sign(OLD);
      await wait(120_000);
      node.offline = false;
      node.slow = 3000;
      fireEvent.click(button("permissions.add-keys.step4.check-again"));
      await wait(500);
      page.unmount();
      await wait(10_000);
      expect(out.errors).toEqual(["permissions.new-password.left-failed"]);
    });

    it("does not wait behind a dialog that stays for a phone to be online again", async () => {
      await start();
      node.plan.push(() => {
        node.offline = true;
        onlineManager.setOnline(false);
        throw lost();
      });
      try {
        sign(OLD);
        await wait(120_000);
        screen.getByText("permissions.add-keys.step4.unclear-title");
      } finally {
        onlineManager.setOnline(true);
      }
    });

    it("does not wait for a read of the page either that waits for the connection", async () => {
      await start();
      node.plan.push(() => {
        node.offline = true;
        onlineManager.setOnline(false);
        throw lost();
      });
      try {
        sign(OLD);
        await wait(70_000);
        // The phone finds a network that does not work, the page reads its account, and it is gone.
        act(() => onlineManager.setOnline(true));
        await wait(1500);
        act(() => onlineManager.setOnline(false));
        await wait(60_000);
        screen.getByText("permissions.add-keys.step4.unclear-title");
      } finally {
        onlineManager.setOnline(true);
      }
    });

    it("does not say that nothing changed after the chain took it, whatever a late node tells", async () => {
      const password = await start();
      node.behind = structuredClone(node.accounts);
      sign(OLD);
      await wait(120_000);
      screen.getByText("permissions.add-keys.step4.unclear-title");
      expect(out.errors).toEqual([]);
      // The one that is asked next is behind as well.
      fireEvent.click(button("permissions.add-keys.step4.check-again"));
      await wait(1000);
      screen.getByText("permissions.add-keys.step4.unclear-title");
      expect(out.errors).toEqual([]);
      node.behind = undefined;
      fireEvent.click(button("permissions.add-keys.step4.check-again"));
      await screen.findByText(DONE, {}, { timeout: 5000 });
      expect(isChangedTo(password)).toBe(true);
    });

    it("does not take what the page had read before for the answer of a node", async () => {
      signIn();
      // The rest of the page looks at the account as well, and signing out ends that.
      const Navbar = () => <i>{useActiveAccount().account?.name}</i>;
      show(<Navbar />);
      const page = dialog("password");
      const password = await saveIt();
      node.plan.push((take) => {
        take();
        node.offline = true;
        throw lost();
      });
      sign(OLD);
      await wait(120_000);
      node.offline = false;
      node.slow = 3000;
      fireEvent.click(button("permissions.add-keys.step4.check-again"));
      await wait(500);
      page.unmount();
      act(() => useGlobalStore.getState().setActiveUser(null));
      await wait(10_000);
      expect(isChangedTo(password)).toBe(true);
      expect(out).toMatchObject({ errors: [], good: ["permissions.new-password.done-saved"] });
    });

    it("tells to keep both passwords when nobody can be asked, and checks again", async () => {
      const password = await start();
      node.plan.push((take) => {
        take();
        node.offline = true;
        throw lost();
      });
      sign(OLD);
      await wait(120_000);
      await screen.findByText("permissions.add-keys.step4.unclear-title");
      expect(shownPassword()).toBe(password);
      expect(out.errors).toEqual([]);
      node.offline = false;
      fireEvent.click(button("permissions.add-keys.step4.check-again"));
      await screen.findByText(DONE, {}, { timeout: 5000 });
      expect(isChangedTo(password)).toBe(true);
    });

    it("takes no other change while it checks again", async () => {
      await start();
      node.plan.push(() => {
        node.offline = true;
        throw lost();
      });
      sign(OLD);
      await wait(120_000);
      node.offline = false;
      node.slow = 9_000;
      fireEvent.click(button("permissions.add-keys.step4.check-again"));
      await wait(1_000);
      cleanup();
      node.slow = 0;
      dialog("password");
      await saveIt();
      sign(OLD);
      await wait(1_000);
      expect(out.errors).toEqual(["permissions.add-keys.step4.earlier-open"]);
      await wait(15_000);
      expect(out.errors[1]).toBe("permissions.new-password.left-failed");
    });
  });

  /** What the node says to one that it got, but whose answer is lost on the way back. */
  const passOn = (ms: number) => {
    node.plan.push((take) => {
      setTimeout(take, ms);
      return badGateway();
    });
    for (let i = 0; i < 12; i++) node.plan.push(badGateway);
  };

  describe("while an earlier one that was left is still open", () => {
    const leaveOneOpen = async (lands?: number) => {
      signIn();
      const page = dialog("password");
      const password = await saveIt();
      node.plan.push((take) => {
        if (lands) setTimeout(take, lands);
        return badGateway();
      });
      for (let i = 0; i < 6; i++) node.plan.push(badGateway);
      sign(OLD);
      await wait(10_000);
      page.unmount();
      node.plan.length = 0;
      return password;
    };

    const EARLIER = "permissions.add-keys.step4.earlier-open";

    it("takes no other one until it has ended, and says so", async () => {
      const t = vi.spyOn(i18next, "t");
      await leaveOneOpen();
      const onHide = vi.fn();
      dialog("password", onHide);
      const password = await saveIt();
      const { length } = node.broadcasts;
      sign(OLD);
      await wait(1_000);
      expect(out.errors).toEqual([EARLIER]);
      expect(t).toHaveBeenCalledWith(EARLIER, { username: "alice" });
      expect(node.broadcasts).toHaveLength(length);
      // The dialog is not held, and what was typed is still there.
      expect(keyField().value).toBe(OLD);
      expect(screen.queryByRole("status")).toBeNull();
      fireEvent.click(screen.getByLabelText("g.close"));
      expect(onHide).toHaveBeenCalled();

      await wait(100_000);
      expect(node.landed).toEqual([]);
      expect(out.errors).toEqual([EARLIER, "permissions.new-password.left-failed"]);
      expect(t).toHaveBeenCalledWith("permissions.new-password.left-failed", {
        username: "alice"
      });
      sign(OLD);
      await wait(5_000);
      await screen.findByText(DONE);
      expect(isChangedTo(password)).toBe(true);
      await wait(120_000);
      expect(out.errors).toHaveLength(2);
      expect(out.good).toEqual([]);
    });

    it("asks again when that one changed the keys after all", async () => {
      const first = await leaveOneOpen(40_000);
      dialog("password");
      await saveIt();
      await wait(60_000);
      expect(isChangedTo(first)).toBe(true);
      expect(out.good).toEqual(["permissions.new-password.done-saved"]);
      sign(first);
      await wait(5_000);
      expect(out.errors).toEqual(["permissions.new-password.keys-changed"]);
      expect(isChangedTo(first)).toBe(true);
    });

    it("does not bring back a key that is revoked meanwhile", async () => {
      const wallet = node.keysOf("alice", "P5wallet").activePubkey;
      node.accounts.alice.active.key_auths.push([wallet, 1]);
      signIn();
      const page = dialog();
      fireEvent.click(await screen.findByText("permissions.manage-keys.add-title"));
      await waitFor(() => expect(button("g.continue").disabled).toBe(false));
      fireEvent.click(button("g.continue"));
      fireEvent.click(await screen.findByText("permissions.add-keys.step3.next-skip"));
      node.plan.push((take) => {
        setTimeout(take, 40_000);
        return badGateway();
      });
      for (let i = 0; i < 6; i++) node.plan.push(badGateway);
      sign(OLD);
      await wait(10_000);
      page.unmount();
      node.plan.length = 0;

      show(<ManageKeysDialog show={true} initialRevokeKey={wallet} onHide={vi.fn()} />);
      await waitFor(() => expect(button("g.continue").disabled).toBe(false));
      fireEvent.click(button("g.continue"));
      await waitFor(() => screen.getByText("permissions.manage-keys.revoke-confirm-title"));
      sign(OLD);
      await wait(1_000);
      // Built from the account as it is now, it would be undone by the one that is still open.
      expect(out.errors).toEqual([EARLIER]);
      expect(node.broadcasts.at(-1).operations[0][1]).toHaveProperty("owner");
      await wait(60_000);
      sign(OLD);
      await wait(5_000);
      const revoked = node.broadcasts.at(-1).operations[0][1];
      expect(revoked.owner).toBeUndefined();
      expect(revoked.active.key_auths.flat()).not.toContain(wallet);
      // The key that was added stays.
      expect(revoked.active.key_auths).toHaveLength(2);
    });

    it("does not wait for ever for a wallet that was never answered", async () => {
      withMetaMask();
      const page = dialog("password");
      await saveIt();
      askMetaMask();
      await wait(3_000);
      page.unmount();
      signIn();
      dialog("password");
      const password = await saveIt();
      sign(OLD);
      await wait(1_000);
      expect(out.errors).toEqual([EARLIER]);
      // What it was asked to sign has expired by then.
      await wait(90_000);
      expect(out.errors).toEqual([EARLIER, "permissions.new-password.left-failed"]);
      sign(OLD);
      await wait(5_000);
      await screen.findByText(DONE);
      expect(isChangedTo(password)).toBe(true);
    });

    it("is not freed by the end of the time that one before it had", async () => {
      signIn();
      const page = dialog("password");
      await saveIt();
      node.slow = 1_000;
      sign(OLD);
      await wait(500);
      page.unmount();
      await wait(1_000);
      node.slow = 0;
      expect(out.errors.splice(0)).toEqual(["permissions.new-password.left-failed"]);
      await wait(90_000);
      await leaveOneOpen();
      dialog("password");
      await saveIt();
      await wait(25_000);
      sign(OLD);
      await wait(1_000);
      expect(out.errors).toEqual([EARLIER]);
    });
  });

  it.each([
    ["is replaced by another one", "P5other"],
    ["is taken off", ""]
  ])("does not say that the old one works when it %s elsewhere meanwhile", async (_, other) => {
    const wallet = node.keysOf("alice", "P5wallet");
    const { owner } = node.accounts.alice;
    owner.key_auths.push([wallet.ownerPubkey, 1]);
    signIn();
    dialog();
    fireEvent.click(await screen.findByText("permissions.manage-keys.add-title"));
    await waitFor(() => expect(button("g.continue").disabled).toBe(false));
    fireEvent.click(button("g.continue"));
    fireEvent.click(await screen.findByText("permissions.add-keys.step3.next-skip"));
    for (let i = 0; i < 40; i++) node.plan.push(badGateway);
    sign(OLD);
    await wait(10_000);
    owner.key_auths = [[other ? node.keysOf("alice", other).ownerPubkey : wallet.ownerPubkey, 1]];
    await wait(100_000);
    expect(out.errors).toEqual(["permissions.new-password.keys-changed"]);
  });

  it("can be closed again after it was closed just before it began", async () => {
    const Page = () => {
      const [isOpen, setIsOpen] = useState(true);
      return (
        <>
          <button onClick={() => setIsOpen(true)}>open</button>
          <ManageKeysDialog show={isOpen} initialMode="password" onHide={() => setIsOpen(false)} />
        </>
      );
    };
    signIn();
    show(<Page />);
    await saveIt();
    node.slow = 1_000;
    // Still there while it fades out.
    key.onDerived = () => screen.getByLabelText("g.close").click();
    sign(OLD);
    for (const ms of [100, 300, 2_000]) await wait(ms);
    key.onDerived = () => {};
    node.slow = 0;
    expect(out.errors).toEqual(["permissions.new-password.left-failed"]);
    expect(node.broadcasts).toHaveLength(0);
    fireEvent.click(screen.getByText("open"));
    await saveIt();
    fireEvent.click(screen.getByLabelText("g.close"));
    for (const ms of [100, 300, 100]) await wait(ms);
    expect(screen.queryByLabelText("g.close")).toBeNull();
  });

  it("leaves the next dialog alone when it was closed just after it was done", async () => {
    signIn();
    const onHide = vi.fn();
    const page = dialog(undefined, onHide);
    fireEvent.click(await screen.findByText("permissions.manage-keys.add-title"));
    await waitFor(() => expect(button("g.continue").disabled).toBe(false));
    fireEvent.click(button("g.continue"));
    fireEvent.click(await screen.findByText("permissions.add-keys.step3.next-skip"));
    sign(OLD);
    await screen.findByText("permissions.add-keys.step4.success", {}, { timeout: 5000 });
    page.unmount();
    await wait(5_000);
    expect(onHide).not.toHaveBeenCalled();
  });

  describe("a key that is revoked", () => {
    const REVOKED = "permissions.manage-keys.revoke-success";
    const walletKey = (name: string) => node.keysOf("alice", name).activePubkey;
    const isThere = (name: string) =>
      node.accounts.alice.active.key_auths.some(([key]: [string]) => key === walletKey(name));
    /** As on the page of the keys: one dialog, which only opens and closes. */
    const Page = () => {
      const [name, setName] = useState("");
      return (
        <>
          <button onClick={() => setName("P5first")}>first</button>
          <button onClick={() => setName("P5second")}>second</button>
          <ManageKeysDialog
            show={!!name}
            initialRevokeKey={name && walletKey(name)}
            onHide={() => setName("")}
          />
        </>
      );
    };
    const ask = async (name: string) => {
      fireEvent.click(screen.getByText(name));
      await waitFor(() => expect(button("g.continue").disabled).toBe(false));
      fireEvent.click(button("g.continue"));
      await waitFor(() => screen.getByText("permissions.manage-keys.revoke-confirm-title"));
    };
    const revoke = async (name: string) => {
      await ask(name);
      sign(OLD);
    };
    const close = () => fireEvent.click(screen.getByLabelText("g.close"));
    beforeEach(() => {
      node.accounts.alice.active.key_auths.push(
        [walletKey("P5first"), 1],
        [walletKey("P5second"), 1]
      );
      signIn();
      show(<Page />);
    });

    it("is gone, and the dialog closes", async () => {
      await revoke("first");
      await screen.findByText(REVOKED, {}, { timeout: 5000 });
      expect(isThere("P5first")).toBe(false);
      expect(isThere("P5second")).toBe(true);
      // React closes it at the end of a wait, the animation takes another one.
      for (const ms of [1_600, 100, 300]) await wait(ms);
      expect(screen.queryByText(REVOKED)).toBeNull();
      expect(out).toMatchObject({ errors: [], good: [REVOKED] });
    });

    it("does not count as another one that is asked for meanwhile", async () => {
      node.plan.push(async (take) => {
        const result = take();
        await new Promise((resolve) => setTimeout(resolve, 12_000));
        const { id } = JSON.parse(node.sent.filter((body) => body.includes("broadcast")).at(-1)!);
        return new Response(JSON.stringify({ jsonrpc: "2.0", id, ...result }));
      });
      await revoke("first");
      await wait(1_000);
      close();
      await wait(500);
      await revoke("second");
      await wait(20_000);
      expect(out).toMatchObject({
        errors: ["permissions.add-keys.step4.earlier-open"],
        good: [REVOKED]
      });
      // Still the question, for the one that is on the account. It would fade out first.
      for (const ms of [100, 400]) await wait(ms);
      screen.getByText("permissions.manage-keys.revoke-confirm-title");
      expect(isThere("P5second")).toBe(true);
    });

    it("is not signed later on, when it was left without a connection", async () => {
      node.offline = true;
      act(() => onlineManager.setOnline(false));
      await revoke("first");
      await wait(500);
      close();
      await wait(60_000);
      node.offline = false;
      act(() => onlineManager.setOnline(true));
      await wait(20_000);
      expect(node.broadcasts).toHaveLength(0);
      expect(out.errors).toEqual(["permissions.add-keys.step1.error-account-not-loaded"]);
    });

    it("is asked for again when it was not signed", async () => {
      node.offline = true;
      await revoke("first");
      await wait(60_000);
      expect(screen.queryByRole("status")).toBeNull();
      node.offline = false;
      sign(node.keysOf("alice", OLD).posting);
      await wait(2_000);
      expect(screen.queryByRole("status")).toBeNull();
      expect(out).toMatchObject({
        errors: [
          "permissions.add-keys.step1.error-account-not-loaded",
          "permissions.keys.error-key-authority"
        ],
        good: []
      });
      expect(node.broadcasts).toHaveLength(0);
    });

    it("is still there when the chain says that the change expired", async () => {
      node.plan.push(() => {
        const { id } = JSON.parse(node.sent.at(-1)!);
        const result = { id: "", block_num: -1, trx_num: -1, expired: true };
        return new Response(JSON.stringify({ jsonrpc: "2.0", id, result }));
      });
      await revoke("first");
      await wait(110_000);
      expect(out).toMatchObject({ errors: ["permissions.manage-keys.revoke-not-done"], good: [] });
      expect(isThere("P5first")).toBe(true);
    });

    const duplicate = {
      error: { code: -32003, message: "Assert Exception: Duplicate transaction check failed" }
    };
    const gone = { errors: [], good: [REVOKED] };
    const unclear = { errors: ["permissions.manage-keys.revoke-unclear"], good: [] };
    it.each<[string, number, object, object]>([
      ["gets into a block later on", 20_000, duplicate, gone],
      ["never gets into one", 0, duplicate, unclear],
      ["was taken, and nobody says by which block", 20_000, { result: { id: "ab" } }, gone]
    ])("is not said to be gone while the change only waits: it %s", async (_, after, answer, end) => {
      node.plan.push((take) => {
        if (after) setTimeout(take, after);
        return answers(answer);
      });
      await revoke("first");
      await wait(10_000);
      expect(out).toMatchObject({ errors: [], good: [] });
      expect(isThere("P5first")).toBe(true);
      await wait(100_000);
      expect(out).toMatchObject(end);
      expect(isThere("P5first")).toBe(!after);
    });

    it("is gone from the page too when nobody can be asked after it was done", async () => {
      node.plan.push((take) => {
        const { id } = JSON.parse(node.sent.at(-1)!);
        node.offline = true;
        return new Response(JSON.stringify({ jsonrpc: "2.0", id, ...take() }));
      });
      await revoke("first");
      await screen.findByText(REVOKED, {}, { timeout: 5000 });
      const { queryKey } = getAccountFullQueryOptions("alice");
      const keys = getQueryClient().getQueryData(queryKey)!.active.key_auths;
      expect(keys.map(([key]) => key)).not.toContain(walletKey("P5first"));
    });

    it("is looked for also after MetaMask signed it and the answer is lost", async () => {
      const wallet = withMetaMask();
      node.plan.push((take) => {
        setTimeout(take, 20_000);
        return badGateway();
      });
      for (let i = 0; i < 20; i++) node.plan.push(badGateway);
      fireEvent.click(screen.getByText("first"));
      await waitFor(() => expect(button("g.continue").disabled).toBe(false));
      fireEvent.click(button("g.continue"));
      await waitFor(() => screen.getByText("permissions.manage-keys.revoke-confirm-title"));
      askMetaMask();
      await wait(2_000);
      await act(() => wallet.answer());
      await wait(40_000);
      expect(isThere("P5first")).toBe(false);
      expect(out).toMatchObject({ errors: [], good: [REVOKED] });
    });

    it.each([
      ["five minutes", 300_000, 50_000],
      ["one minute", 60_000, 55_000]
    ])("is looked for long enough when the page slept for %s before it was signed", async (_, slept, lands) => {
      const sleep = sleepBeforeSigning(slept);
      landsAfter(lands);
      await revoke("first");
      await wait(47_000);
      expect(sleep.isOver).toBe(true);
      expect(isThere("P5first")).toBe(true);
      expect(out).toMatchObject({ errors: [], good: [] });
      await wait(20_000);
      expect(isThere("P5first")).toBe(false);
      expect(out).toMatchObject({ errors: [], good: [REVOKED] });
    });

    it("is looked for long enough when it slept before MetaMask was asked", async () => {
      const wallet = withMetaMask();
      const sleep = sleepBeforeSigning(75_000);
      landsAfter(25_000);
      await ask("first");
      askMetaMask();
      await wait(4_000);
      expect(sleep.isOver).toBe(true);
      await act(() => wallet.answer());
      await wait(50_000);
      expect(isThere("P5first")).toBe(false);
      expect(out).toMatchObject({ errors: [], good: [REVOKED] });
    });

    it("is looked for also when somebody took five minutes in the extension", async () => {
      let answer = (_: object) => {};
      const requestBroadcast = (_a: unknown, _o: unknown, _k: unknown, done: typeof answer) =>
        void (answer = done);
      vi.stubGlobal("hive_keychain", { requestBroadcast });
      signIn("keychain");
      await ask("first");
      fireEvent.click(button("key-or-hot.with-extension"));
      await wait(300_000);
      const { active } = node.accounts.alice;
      setTimeout(() => {
        active.key_auths = active.key_auths.filter(([key]: [string]) => key !== walletKey("P5first"));
      }, 6_000);
      await act(async () => answer({ success: true, result: { tx_id: "ab" } }));
      await wait(20_000);
      expect(out).toMatchObject({ errors: [], good: [REVOKED] });
    });

    it("is not signed when the dialog is closed while the account is read", async () => {
      node.slow = 2_000;
      await revoke("first");
      await wait(500);
      close();
      await wait(500);
      await wait(5_000);
      expect(node.broadcasts).toHaveLength(0);
      expect(out.errors).toEqual(["permissions.manage-keys.revoke-not-done"]);
    });

    it("is not signed either while the dialog fades out", async () => {
      node.slow = 1_000;
      await revoke("first");
      await isAccountRead();
      await wait(900);
      close();
      await wait(150);
      expect(node.broadcasts).toHaveLength(0);
      await wait(5_000);
      expect(node.broadcasts).toHaveLength(0);
      expect(out.errors).toEqual(["permissions.manage-keys.revoke-not-done"]);
    });

    it("is looked for on the account when the answer is lost, and nothing else is signed before", async () => {
      passOn(40_000);
      await revoke("first");
      await wait(10_000);
      expect(out.errors).toEqual([]);
      close();
      await wait(500);
      const { length } = node.broadcasts;
      await revoke("second");
      await wait(1_000);
      expect(out.errors).toEqual(["permissions.add-keys.step4.earlier-open"]);
      expect(node.broadcasts).toHaveLength(length);
      await wait(40_000);
      expect(isThere("P5first")).toBe(false);
      expect(out.good).toEqual([REVOKED]);
    });

    it("is known to be there still before another one is taken, when no node answers", async () => {
      for (let i = 0; i < 12; i++) {
        node.plan.push(async () => {
          await new Promise((resolve) => setTimeout(resolve, 15_000));
          throw new DOMException("signal timed out", "TimeoutError");
        });
      }
      await revoke("first");
      await wait(110_000);
      expect(out.errors).toEqual(["permissions.manage-keys.revoke-not-done"]);
      expect(screen.queryByRole("status")).toBeNull();
    });

    it("does not wait for ever for MetaMask", async () => {
      withMetaMask();
      fireEvent.click(screen.getByText("first"));
      await waitFor(() => expect(button("g.continue").disabled).toBe(false));
      fireEvent.click(button("g.continue"));
      await waitFor(() => screen.getByText("permissions.manage-keys.revoke-confirm-title"));
      askMetaMask();
      await wait(110_000);
      expect(out.errors).toEqual(["permissions.manage-keys.revoke-not-done"]);
      expect(screen.queryByRole("status")).toBeNull();
    });

    it.each([false, true])("holds the account two minutes when nobody ever answers (app: %s)", async (isApp) => {
      if (isApp) {
        signIn("keychain-mobile");
        fireEvent.click(screen.getByText("first"));
        await waitFor(() => expect(button("g.continue").disabled).toBe(false));
        fireEvent.click(button("g.continue"));
        fireEvent.click(button("key-or-hot.with-keychain-mobile"));
      } else {
        // Installed, but not asked.
        vi.stubGlobal("hive_keychain", {});
        node.plan.push((() => new Promise(() => {})) as never);
        await revoke("first");
      }
      await wait(1_000);
      close();
      await wait(500);
      await wait(110_000);
      await revoke("second");
      await wait(1_000);
      expect(out.errors).toEqual(["permissions.add-keys.step4.earlier-open"]);
      await wait(10_000);
      sign(OLD);
      await wait(5_000);
      expect(isThere("P5second")).toBe(false);
    });

    it("is not asked of an extension while another change is open", async () => {
      const requestBroadcast = vi.fn();
      vi.stubGlobal("hive_keychain", { requestBroadcast });
      passOn(40_000);
      await revoke("first");
      await wait(5_000);
      close();
      await wait(500);
      signIn("keychain");
      fireEvent.click(screen.getByText("second"));
      await waitFor(() => expect(button("g.continue").disabled).toBe(false));
      fireEvent.click(button("g.continue"));
      fireEvent.click(button("key-or-hot.with-extension"));
      await wait(1_000);
      expect(requestBroadcast).not.toHaveBeenCalled();
      expect(out.errors).toEqual(["permissions.add-keys.step4.earlier-open"]);
    });

    it("waits for the window of an extension, which would bring back what goes meanwhile", async () => {
      let answer = (_: object) => {};
      const requestBroadcast = vi.fn((_a, _o, _k, done) => void (answer = done));
      vi.stubGlobal("hive_keychain", { requestBroadcast });
      signIn("keychain");
      fireEvent.click(screen.getByText("first"));
      await waitFor(() => expect(button("g.continue").disabled).toBe(false));
      fireEvent.click(button("g.continue"));
      fireEvent.click(button("key-or-hot.with-extension"));
      await wait(1_000);
      expect(requestBroadcast).toHaveBeenCalledTimes(1);
      close();
      await wait(300_000);
      await revoke("second");
      await wait(1_000);
      expect(out.errors.splice(0)).toEqual(["permissions.add-keys.step4.earlier-open"]);
      expect(node.broadcasts).toHaveLength(0);

      answer({ success: false, error: "user_cancel", message: "Request was canceled by the user." });
      await wait(5_000);
      sign(OLD);
      await wait(5_000);
      expect(isThere("P5second")).toBe(false);
    });

    it("is signed once, whatever is clicked", async () => {
      passOn(5_000);
      await revoke("first");
      for (let i = 0; i < 3; i++) {
        fireEvent.click(button("key-or-hot.sign"));
        await wait(200);
      }
      await wait(20_000);
      expect(out).toMatchObject({ errors: [], good: [REVOKED] });
    });

    it.each([
      ["is still there when it got nowhere", false, "permissions.manage-keys.revoke-not-done"],
      ["may be gone when nobody can be asked", true, "permissions.manage-keys.revoke-unclear"]
    ])("%s", async (_, isOffline, message) => {
      const t = vi.spyOn(i18next, "t");
      for (let i = 0; i < 40; i++) node.plan.push(badGateway);
      await revoke("first");
      await wait(5_000);
      node.offline = isOffline;
      await wait(140_000);
      expect(out).toMatchObject({ errors: [message], good: [] });
      expect(t).toHaveBeenCalledWith(message, { username: "alice" });
      // To be tried again.
      expect(keyField().value).toBe(OLD);
      t.mockRestore();
    });

    it.each([
      ["was cancelled", { error: "user_cancel", message: "Request was canceled by the user." }],
      ["does not say why it failed", { message: "" }]
    ])("does not wait when the extension %s", async (_, answer) => {
      const requestBroadcast = vi.fn((_a, _o, _k, done) => done({ success: false, ...answer }));
      vi.stubGlobal("hive_keychain", { requestBroadcast });
      signIn("keychain");
      fireEvent.click(screen.getByText("first"));
      await waitFor(() => expect(button("g.continue").disabled).toBe(false));
      fireEvent.click(button("g.continue"));
      fireEvent.click(button("key-or-hot.with-extension"));
      await wait(1_000);
      expect(requestBroadcast).toHaveBeenCalledTimes(1);
      expect(out.errors).toHaveLength(1);
      expect(out.errors[0]).not.toContain("revoke-");
      expect(screen.queryByRole("status")).toBeNull();
    });

    it.each([
      ["is gone when it is asked for again", false, false],
      ["is gone also for somebody who left then", true, false],
      ["may be gone when nobody can be asked then", true, true]
    ])("%s, after a try that got through and was said to be refused", async (_, isLeft, isLost) => {
      looksRefused();
      await revoke("first");
      await wait(10_000);
      expect(isThere("P5first")).toBe(false);
      expect(out.errors.splice(0)).toEqual(["words of one node"]);
      const { length } = node.broadcasts;
      node.slow = 1_000;
      sign(OLD);
      if (isLeft) close();
      await wait(500);
      node.offline = isLost;
      await wait(15_000);
      expect(out).toMatchObject(
        isLost
          ? { errors: ["permissions.manage-keys.revoke-unclear"], good: [] }
          : { errors: [], good: [REVOKED] }
      );
      expect(node.broadcasts).toHaveLength(length);
    });

    it("says at once why the chain refuses it", async () => {
      node.plan.push(() => {
        const { id } = JSON.parse(node.sent.filter((body) => body.includes("broadcast")).at(-1)!);
        const error = { code: -32003, message: "Assert Exception: not enough RC mana" };
        return new Response(JSON.stringify({ jsonrpc: "2.0", id, error }));
      });
      await revoke("first");
      await wait(5_000);
      expect(out.errors).toHaveLength(1);
      expect(out.errors[0]).not.toContain("revoke-");
      expect(isThere("P5first")).toBe(true);
    });
  });

  it("is refused at once for a wrong password, which stays in its field", async () => {
    signIn();
    dialog("password");
    const password = await saveIt();
    const wrong = node.keysOf("alice", "P5other").owner;
    sign(wrong);
    await waitFor(() => expect(out.errors).toEqual(["permissions.keys.error-key-authority"]));
    expect(keyField().value).toBe(wrong);
    expect(node.broadcasts).toHaveLength(0);
    sign(OLD);
    await screen.findByText(DONE, {}, { timeout: 5000 });
    expect(isChangedTo(password)).toBe(true);
  });

  it("asks about a key that was added since the page was opened", async () => {
    signIn();
    dialog("password");
    await saveIt();
    const wallet = node.keysOf("alice", "P5wallet").activePubkey;
    node.accounts.alice.active.key_auths.push([wallet, 1]);
    sign(OLD);
    await waitFor(() => expect(out.errors).toEqual(["permissions.new-password.keys-changed"]));
    expect(node.broadcasts).toHaveLength(0);

    fireEvent.click(button("g.back"));
    const boxes = await screen.findAllByRole<HTMLInputElement>("checkbox");
    expect(boxes).toHaveLength(4);
    fireEvent.click(boxes[2]);
    fireEvent.click(button("permissions.add-keys.step3.next-with-revoke"));
    sign(OLD);
    await screen.findByText(DONE, {}, { timeout: 5000 });
    expect(node.accounts.alice.active.key_auths).toHaveLength(2);
    expect(node.accounts.alice.active.key_auths.flat()).toContain(wallet);
  });

  it("does not replace the keys of an account that needs two signatures by now", async () => {
    signIn();
    dialog("password");
    await saveIt();
    node.accounts.alice.active.weight_threshold = 2;
    sign(OLD);
    await waitFor(() => expect(out.errors).toEqual(["permissions.new-password.keys-changed"]));
    expect(node.broadcasts).toHaveLength(0);
  });

  it("shows the only key of an account when it was changed elsewhere", async () => {
    signIn();
    dialog("password");
    await saveIt();
    const other = node.keysOf("alice", "P5other").postingPubkey;
    node.accounts.alice.posting.key_auths = [[other, 1]];
    sign(OLD);
    await waitFor(() => expect(out.errors).toEqual(["permissions.new-password.keys-changed"]));

    fireEvent.click(button("g.back"));
    await screen.findByText(other);
    fireEvent.click(button("permissions.add-keys.step3.next-with-revoke"));
    sign(OLD);
    await screen.findByText(DONE, {}, { timeout: 5000 });
    expect(node.accounts.alice.posting.key_auths.flat()).not.toContain(other);
  });

  it("does not take over what was ticked for adding keys", async () => {
    node.accounts.alice.active.key_auths.push([node.keysOf("alice", "P5wallet").activePubkey, 1]);
    signIn();
    dialog();
    fireEvent.click(await screen.findByText("permissions.manage-keys.add-title"));
    await waitFor(() => expect(button("g.continue").disabled).toBe(false));
    fireEvent.click(button("g.continue"));
    fireEvent.click(await screen.findByText("permissions.add-keys.step3.next-skip"));
    for (let i = 0; i < 3; i++) fireEvent.click(button("g.back"));
    fireEvent.click(screen.getByText("permissions.new-password.title"));
    await saveIt();
    const boxes = await screen.findAllByRole<HTMLInputElement>("checkbox");
    expect(boxes.map((box) => box.checked)).toEqual([true, true, true, true]);
  });

  it("names the accounts that can sign for this one with any password", async () => {
    node.accounts.alice.owner.account_auths = [["bob", 1]];
    node.accounts.alice.active.account_auths = [
      ["bob", 1],
      ["carol", 1]
    ];
    const t = vi.spyOn(i18next, "t");
    signIn();
    dialog("password");
    await saveIt();
    screen.getByText("permissions.new-password.other-accounts");
    expect(t).toHaveBeenCalledWith("permissions.new-password.other-accounts", {
      accounts: "@bob, @carol"
    });
    t.mockRestore();
  });

  it("does not say that all keys go when one stays in another place", async () => {
    const wallet = node.keysOf("alice", "P5wallet").activePubkey;
    node.accounts.alice.active.key_auths.push([wallet, 1]);
    node.accounts.alice.posting.key_auths.push([wallet, 1]);
    signIn();
    dialog("password");
    await saveIt();
    const boxes = await screen.findAllByRole<HTMLInputElement>("checkbox");
    fireEvent.click(boxes[4]);
    fireEvent.click(button("permissions.add-keys.step3.next-with-revoke"));
    screen.getByText("permissions.new-password.ticked-keys");
  });

  it("ends well in a browser without room for the new sign-in", async () => {
    signIn();
    dialog("password");
    const password = await saveIt();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    sign(OLD);
    await screen.findByText(DONE, {}, { timeout: 5000 });
    expect(isChangedTo(password)).toBe(true);
  });

  it.each<[string, () => void, string?]>([
    ["signs in with MetaMask", () => {}, "metamask"],
    ["needs two signatures", () => void (node.accounts.alice.active.weight_threshold = 2)]
  ])("is not offered to somebody who %s", async (_, set, loginType) => {
    set();
    signIn(loginType);
    dialog();
    await screen.findByText("permissions.manage-keys.add-title");
    await wait(1000);
    expect(screen.queryByText("permissions.new-password.title")).toBeNull();
  });
});
