import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useActiveAccount } from "@/core/hooks/use-active-account";

const h = vi.hoisted(() => ({
  path: "/hot",
  loginType: "privateKey",
  callRPC: vi.fn(),
  dialog: { onHide: undefined as undefined | (() => void) }
}));

vi.mock("@/core/hooks/use-active-account");
vi.mock("next/navigation", () => ({ usePathname: () => h.path }));
vi.mock("@/utils/user-token", () => ({ getLoginType: () => h.loginType }));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  callRPC: h.callRPC
}));
vi.mock(
  "@/app/(dynamicPages)/profile/[username]/permissions/_components/manage-keys-dialog",
  () => ({
    ManageKeysDialog: ({ initialMode, onHide }: { initialMode: string; onHide: () => void }) => {
      h.dialog.onHide = onHide;
      return <p>dialog {initialMode}</p>;
    }
  })
);

import { PasswordNotice } from "@/features/password-notice";

const DAY = 24 * 60 * 60 * 1000;
const chainTime = (daysAgo: number) =>
  new Date(Date.now() - daysAgo * DAY).toISOString().slice(0, 19);
const owned = (last_owner_update: string) => ({
  accounts: [{ name: "alice", last_owner_update }]
});

const signIn = (account: object | null = {}) =>
  vi.mocked(useActiveAccount).mockReturnValue(
    (account
      ? {
          username: "alice",
          activeUser: { username: "alice" },
          account: { name: "alice", created: chainTime(400), recovery_account: "ecency", ...account }
        }
      : { username: null, activeUser: null, account: null }) as never
  );

const open = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PasswordNotice>
        <p>announcements</p>
      </PasswordNotice>
    </QueryClientProvider>
  );
const notice = () => screen.queryByText("password-notice.title");
const settled = async () => {
  await waitFor(() => expect(screen.getByText("announcements")).toBeTruthy());
  expect(notice()).toBeNull();
};

describe("the notice for an account that still has its first password", () => {
  beforeEach(() => {
    localStorage.clear();
    h.path = "/hot";
    h.loginType = "privateKey";
    h.callRPC.mockReset().mockResolvedValue(owned("1970-01-01T00:00:00"));
    signIn();
  });
  afterEach(() => vi.useRealTimers());

  it("is shown in place of the announcements", async () => {
    open();
    await screen.findByText("password-notice.title");
    expect(screen.queryByText("announcements")).toBeNull();
  });

  it("is not shown once the password was changed, and the chain is not asked again", async () => {
    h.callRPC.mockResolvedValue(owned("2024-02-03T04:05:06"));
    open().unmount();
    open();
    await settled();
    expect(h.callRPC).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(localStorage.length).toBe(1));
    open();
    expect(h.callRPC).toHaveBeenCalledTimes(2);
  });

  it.each<[string, () => void]>([
    ["a visitor who is not signed in", () => signIn(null)],
    ["an account made elsewhere", () => signIn({ recovery_account: "someone" })],
    ["an account younger than three months", () => signIn({ created: chainTime(80) })],
    ["an account that signs in with MetaMask", () => void (h.loginType = "metamask")],
    ["a post being written", () => void (h.path = "/publish/drafts/1")],
    ["a chat", () => void (h.path = "/chats/hive-1")]
  ])("leaves out %s, without a question to the chain", async (_, set) => {
    set();
    open();
    await settled();
    expect(h.callRPC).not.toHaveBeenCalled();
  });

  it("stays away when the chain can not be read", async () => {
    h.callRPC.mockRejectedValue(new Error("no node"));
    open();
    await settled();
    expect(localStorage.length).toBe(0);
  });

  it("is hidden for three months after Not now, for this account only", async () => {
    const page = open();
    fireEvent.click(await screen.findByText("password-notice.later"));
    expect(notice()).toBeNull();
    // No other card jumps in at the very moment this one was closed.
    expect(screen.queryByText("announcements")).toBeNull();
    page.unmount();

    const again = open();
    await settled();
    again.unmount();

    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + 91 * DAY);
    const later = open();
    await screen.findByText("password-notice.title");
    later.unmount();
    vi.mocked(Date.now).mockReturnValue(now + DAY);

    vi.mocked(useActiveAccount).mockReturnValue({
      username: "bob",
      activeUser: { username: "bob" },
      account: { name: "bob", created: chainTime(400), recovery_account: "ecency" }
    } as never);
    h.callRPC.mockResolvedValue({ accounts: [{ name: "bob", last_owner_update: "1970-01-01T00:00:00" }] });
    open();
    await screen.findByText("password-notice.title");
    vi.mocked(Date.now).mockRestore();
  });

  it("opens the new password dialog, which stays open when the password has changed", async () => {
    const client = new QueryClient();
    const page = () => (
      <QueryClientProvider client={client}>
        <PasswordNotice>
          <p>announcements</p>
        </PasswordNotice>
      </QueryClientProvider>
    );
    const { rerender } = render(page());
    fireEvent.click(await screen.findByText("password-notice.create"));
    await screen.findByText("dialog password");
    h.callRPC.mockResolvedValue(owned("2026-12-24T10:00:00"));
    await client.invalidateQueries();
    rerender(page());
    expect(screen.getByText("dialog password")).toBeTruthy();
    act(() => h.dialog.onHide!());
    expect(screen.queryByText("dialog password")).toBeNull();
    expect(notice()).toBeNull();
  });
});
