import { beforeEach, describe, expect, it, vi } from "vitest";

const helpers = vi.hoisted(() => ({ setActiveUserCookie: vi.fn(), removeActiveUserCookie: vi.fn() }));
vi.mock("@/utils/active-user-cookie", () => helpers);
const cookies = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn(), remove: vi.fn() }));
vi.mock("js-cookie", () => ({ default: cookies }));
vi.mock("@/core/sentry/lazy-sentry", () => ({ sentry: { setUser: vi.fn() } }));

import { createAuthenticationActions } from "@/core/global-store/modules/authentication-module";
import * as ls from "@/utils/local-storage";

function actionsFor(currentUsername: string | null) {
  const state = { activeUser: currentUsername ? ({ username: currentUsername } as any) : null };
  return createAuthenticationActions(
    (patch) => Object.assign(state, patch),
    () => state as any
  );
}

describe("the auth store writes cookies through the helpers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    ls.set("user_alice", "x");
    ls.set("user_bob", "x");
  });

  it("on page-load restore and login", () => {
    actionsFor(null).setActiveUser("alice");

    expect(helpers.setActiveUserCookie).toHaveBeenCalledWith("alice");
    expect(cookies.set).not.toHaveBeenCalled();
  });

  it("on account switch", () => {
    cookies.get.mockReturnValue("alice");
    actionsFor("alice").setActiveUser("bob");

    expect(helpers.setActiveUserCookie).toHaveBeenCalledWith("bob");
  });

  it("when this tab's account is chosen again after another tab switched away", () => {
    cookies.get.mockReturnValue("bob");
    actionsFor("alice").setActiveUser("alice");

    expect(helpers.setActiveUserCookie).toHaveBeenCalledWith("alice");
    expect(cookies.set).not.toHaveBeenCalled();
  });

  it("not when the same account is already the browser's", () => {
    cookies.get.mockReturnValue("alice");
    actionsFor("alice").setActiveUser("alice");

    expect(helpers.setActiveUserCookie).not.toHaveBeenCalled();
  });

  it("on logout", () => {
    cookies.get.mockReturnValue("alice");
    actionsFor("alice").setActiveUser(null);

    expect(helpers.removeActiveUserCookie).toHaveBeenCalledTimes(1);
    expect(cookies.remove).not.toHaveBeenCalled();
  });
});
