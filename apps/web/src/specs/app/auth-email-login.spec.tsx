import "@testing-library/jest-dom";
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

// The "account created" e-mail opens /auth?code=...&username=... This browser did
// not start that login, so the page asks before it exchanges the code (#2304).

const h = vi.hoisted(() => ({
  params: new URLSearchParams(),
  push: vi.fn(),
  renew: vi.fn(),
  toggle: vi.fn(),
  addUser: vi.fn(),
  setActiveUser: vi.fn(),
  record: vi.fn(async () => undefined),
  open: vi.fn(),
  mobile: false,
  activeUser: null as null | { username: string }
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: h.push }),
  useSearchParams: () => h.params
}));
vi.mock("@/api/mutations", () => ({
  useHsLoginRefresh: () => ({ mutateAsync: h.renew }),
  useRecordUserActivity: () => ({ mutateAsync: h.record })
}));
vi.mock("@/core/global-store", () => ({
  useGlobalStore: (pick: (s: any) => unknown) =>
    pick({
      addUser: h.addUser,
      setActiveUser: h.setActiveUser,
      toggleUiProp: h.toggle,
      activeUser: h.activeUser
    })
}));
vi.mock("@/core/sentry/lazy-sentry", () => ({ sentry: { captureException: vi.fn() } }));
vi.mock("@/utils", async () => await vi.importActual<any>("@/utils/hive-signer"));
vi.mock("@/utils/auth-transfer", async () => ({
  ...(await vi.importActual<any>("@/utils/auth-transfer")),
  canOpenApp: () => h.mobile,
  openInApp: h.open
}));
vi.mock("@/features/shared/user-avatar", () => ({ UserAvatar: () => null }));

import { AuthPage } from "@/app/auth/_page";
import AuthApp from "@/app/auth/app/page";
import { b64uEnc } from "@/utils/b64";

const DAY = 24 * 60 * 60;
const code = (author = "alice", age = 60) =>
  b64uEnc(
    JSON.stringify({
      signed_message: { type: "code", app: "ecency.app" },
      authors: [author],
      timestamp: Math.floor(Date.now() / 1000) - age,
      signatures: ["s"]
    })
  );
const answer = (username = "alice") => ({
  username,
  access_token: "access",
  refresh_token: "refresh",
  expires_in: 604800
});

const link = (params: Record<string, string>) => {
  h.params = new URLSearchParams(params);
  return render(<AuthPage />);
};
const loginButton = () => screen.findByRole("button", { name: "hs-login.email-login" });
const press = async (element: HTMLElement) =>
  act(async () => {
    fireEvent.click(element);
  });

beforeEach(() => {
  localStorage.clear();
  for (const fn of [h.push, h.toggle, h.addUser, h.setActiveUser, h.record, h.open]) fn.mockClear();
  h.activeUser = null;
  h.mobile = false;
  h.renew.mockReset();
  h.renew.mockResolvedValue(answer());
});

describe("login link of the account e-mail", () => {
  it("asks first and sends nothing", async () => {
    link({ code: code(), username: "alice" });
    expect(await loginButton()).toBeInTheDocument();
    expect(screen.getByText("@alice")).toBeInTheDocument();
    expect(h.renew).not.toHaveBeenCalled();
    expect(h.push).not.toHaveBeenCalled();
  });

  it("signs in once the button is pressed, and only once", async () => {
    let finish = (_: unknown) => {};
    h.renew.mockImplementation(() => new Promise((r) => (finish = r)));
    const c = code();
    link({ code: c, username: "alice" });
    const button = await loginButton();
    await press(button);
    await press(button);
    expect(h.renew).toHaveBeenCalledTimes(1);
    expect(h.renew).toHaveBeenCalledWith({ code: c });
    await act(async () => finish(answer()));
    expect(h.addUser).toHaveBeenCalledWith(
      expect.objectContaining({ username: "alice", accessToken: "access", loginType: "hivesigner" })
    );
    // Without the time the new token counts as expired and is renewed at once.
    expect(Date.now() - h.addUser.mock.calls[0][0].tokenObtainedAt).toBeLessThan(60_000);
    expect(h.setActiveUser).toHaveBeenCalledWith("alice");
    expect(h.record).toHaveBeenCalledWith({ ty: 20, username: "alice" });
    expect(h.push).toHaveBeenCalledWith("/@alice/feed");
  });

  it.each([
    ["names another account", () => code("mallory"), "hs-login.email-invalid"],
    ["cannot be read", () => "nonsense", "hs-login.email-invalid"],
    ["is older than 7 days", () => code("alice", 8 * DAY), "hs-login.email-expired"]
  ])("refuses a code that %s", async (_label, make, text) => {
    link({ code: make(), username: "alice" });
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "hs-login.email-login" })).toBeNull();
    await press(screen.getByRole("button", { name: "g.login" }));
    expect(h.toggle).toHaveBeenCalledWith("login");
    expect(h.renew).not.toHaveBeenCalled();
  });

  it("does not sign in when the answer is for another account", async () => {
    h.renew.mockResolvedValue(answer("mallory"));
    link({ code: code(), username: "alice" });
    await press(await loginButton());
    expect(await screen.findByText("hs-login.email-failed")).toBeInTheDocument();
    expect(h.addUser).not.toHaveBeenCalled();
    expect(h.setActiveUser).not.toHaveBeenCalled();
  });

  it("shows a failed exchange and can try again", async () => {
    h.renew.mockRejectedValueOnce(new Error("down"));
    link({ code: code(), username: "alice" });
    await press(await loginButton());
    expect(await screen.findByText("hs-login.email-failed")).toBeInTheDocument();
    await press(await loginButton());
    await waitFor(() => expect(h.setActiveUser).toHaveBeenCalledWith("alice"));
  });

  it("keeps the account of a visitor who declines", async () => {
    h.activeUser = { username: "bob" };
    link({ code: code(), username: "alice" });
    await loginButton();
    await press(screen.getByRole("button", { name: "g.cancel" }));
    expect(h.push).toHaveBeenCalledWith("/");
    expect(h.renew).not.toHaveBeenCalled();
    expect(h.setActiveUser).not.toHaveBeenCalled();
  });

  it("offers the app on a phone only, and hands the login to it", async () => {
    const page = link({ code: code(), username: "alice" });
    await loginButton();
    expect(screen.queryByRole("button", { name: "hs-login.email-open-app" })).toBeNull();
    page.unmount();

    h.mobile = true;
    link({ code: code(), username: "alice" });
    await press(await screen.findByRole("button", { name: "hs-login.email-open-app" }));
    expect(h.open).toHaveBeenCalledWith(
      "ecency://auth-transfer?username=alice&accessToken=access&refreshToken=refresh&expiresIn=604800"
    );
    expect(h.setActiveUser).not.toHaveBeenCalled();
  });

  it("does not ask when HiveSigner answers a login: that one brings a state", () => {
    link({ code: code(), username: "alice", state: "one-time" });
    expect(screen.queryByText("hs-login.email-title")).toBeNull();
    expect(h.renew).not.toHaveBeenCalled();
    expect(h.push).toHaveBeenCalledWith("/");
  });
});

// The same link under a path of its own (ecency/vision-mobile#3819): the app can claim that path,
// a phone without the app gets this page.
describe("/auth/app", () => {
  const appLink = (params: Record<string, string>) => {
    h.params = new URLSearchParams(params);
    return render(<AuthApp />);
  };

  it("asks, then signs in", async () => {
    appLink({ code: code(), username: "alice" });
    const button = await loginButton();
    expect(h.renew).not.toHaveBeenCalled();
    await press(button);
    await waitFor(() => expect(h.setActiveUser).toHaveBeenCalledWith("alice"));
  });

  it.each([
    ["nothing", {}],
    ["no account", { code: code() }],
    ["another account", { code: code("bob"), username: "alice" }]
  ])("offers the normal login for a link with %s", async (_label, params) => {
    appLink(params as Record<string, string>);
    expect(await screen.findByText("hs-login.email-invalid")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "hs-login.email-login" })).toBeNull();
    await press(screen.getByRole("button", { name: "g.login" }));
    expect(h.toggle).toHaveBeenCalledWith("login");
    expect(h.renew).not.toHaveBeenCalled();
  });

  it("is never the HiveSigner callback, whatever the link carries", async () => {
    appLink({ code: code(), username: "alice", state: "0".repeat(32) });
    expect(await loginButton()).toBeInTheDocument();
    expect(h.renew).not.toHaveBeenCalled();
    expect(h.push).not.toHaveBeenCalled();
  });
});
