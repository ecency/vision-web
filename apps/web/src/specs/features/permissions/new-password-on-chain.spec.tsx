import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";

const out = vi.hoisted(() => {
  const errors: string[] = [];
  return { errors, toasts: { error: (m: string) => void errors.push(m), success: () => {} } };
});
vi.mock("@ecency/sdk", async () => await vi.importActual("@ecency/sdk"));
vi.mock("@ecency/sdk/wallets", async () => await vi.importActual("@ecency/sdk/wallets"));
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

import { useGlobalStore } from "@/core/global-store";
import { getQueryClient } from "@/core/react-query";
import { PasswordNotice } from "@/features/password-notice";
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
const ownerKeys = () => node.accounts.alice.owner.key_auths.map(([key]: [string]) => key);
const isChangedTo = (password: string) =>
  ownerKeys().join() === node.keysOf("alice", password).ownerPubkey;

describe("a new password, against a node that checks signatures", () => {
  beforeEach(async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    localStorage.clear();
    out.errors.length = 0;
    files = [];
    (globalThis as any).clientQueryClient = undefined;
    node = await makeHiveNode();
    node.add("alice", OLD);
    URL.createObjectURL = (blob) => `blob:${files.push(blob as Blob)}`;
    URL.revokeObjectURL = () => {};
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    act(() => useGlobalStore.getState().setActiveUser(null));
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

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
    const badGateway = () => new Response("<html>502</html>", { status: 502 });
    const start = async () => {
      signIn();
      dialog("password");
      const password = await saveIt();
      return password;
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
      const password = await start();
      node.plan.push((take) => {
        setTimeout(take, 20_000);
        return badGateway();
      });
      for (let i = 0; i < 20; i++) node.plan.push(badGateway);
      sign(OLD);
      await wait(15_000);
      expect(out.errors).toEqual([]);
      screen.getByText("permissions.add-keys.step4.checking");
      await wait(20_000);
      await screen.findByText(DONE);
      expect(isChangedTo(password)).toBe(true);
    });

    it("says that it failed only when the change can not come any more", async () => {
      await start();
      for (let i = 0; i < 20; i++) node.plan.push(badGateway);
      sign(OLD);
      await wait(60_000);
      expect(out.errors).toEqual([]);
      await wait(20_000);
      expect(out.errors).toHaveLength(1);
      // The form is back, with what was typed.
      expect(keyField().value).toBe(OLD);
      expect(isChangedTo(OLD)).toBe(true);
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
      expect(out.errors).toEqual([]);
      node.offline = false;
      fireEvent.click(button("permissions.add-keys.step4.check-again"));
      await screen.findByText(DONE, {}, { timeout: 5000 });
      expect(isChangedTo(password)).toBe(true);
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
