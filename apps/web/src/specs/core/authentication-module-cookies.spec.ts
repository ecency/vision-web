import { beforeEach, describe, expect, it, vi } from "vitest";

const helpers = vi.hoisted(() => ({
  setActiveUserCookie: vi.fn(),
  removeActiveUserCookie: vi.fn(),
  setSignedInMarker: vi.fn()
}));
vi.mock("@/utils/active-user-cookie", () => helpers);
const cookies = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn(), remove: vi.fn() }));
vi.mock("js-cookie", () => ({ default: cookies }));
vi.mock("@/core/sentry/lazy-sentry", () => ({ sentry: { setUser: vi.fn() } }));

import type { Account, ActiveUser } from "@/entities";
import {
  createAuthenticationActions,
  type AuthenticationState
} from "@/core/global-store/modules/authentication-module";
import * as ls from "@/utils/local-storage";

function actionsFor(currentUsername: string | null) {
  const activeUser: ActiveUser | null = currentUsername
    ? { username: currentUsername, data: { name: currentUsername } as Account }
    : null;
  const state: AuthenticationState = { activeUser };
  return createAuthenticationActions(
    (patch) => Object.assign(state, patch),
    () => state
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
    expect(helpers.setSignedInMarker).toHaveBeenCalledWith(true);
    expect(cookies.set).not.toHaveBeenCalled();
  });

  it("a restore whose account record is gone stays signed out and drops the marker", () => {
    // active_user survived, but the saved user_<name> record did not
    actionsFor(null).setActiveUser("carol");

    expect(helpers.setSignedInMarker).toHaveBeenCalledWith(false);
    expect(helpers.setSignedInMarker).not.toHaveBeenCalledWith(true);
  });

  it("on account switch", () => {
    cookies.get.mockReturnValue("alice");
    actionsFor("alice").setActiveUser("bob");

    expect(helpers.setActiveUserCookie).toHaveBeenCalledWith("bob");
    expect(helpers.setSignedInMarker).toHaveBeenCalledWith(true);
  });

  it("when this tab's account is chosen again after another tab switched away", () => {
    cookies.get.mockReturnValue("bob");
    actionsFor("alice").setActiveUser("alice");

    expect(helpers.setActiveUserCookie).toHaveBeenCalledWith("alice");
    expect(helpers.setSignedInMarker).toHaveBeenCalledWith(true);
    expect(cookies.set).not.toHaveBeenCalled();
  });

  it("re-selecting the browser's account leaves active_user alone but restores a missing marker", () => {
    cookies.get.mockReturnValue("alice");
    actionsFor("alice").setActiveUser("alice");

    expect(helpers.setActiveUserCookie).not.toHaveBeenCalled();
    expect(helpers.setSignedInMarker).toHaveBeenCalledWith(true);
  });

  it("staying signed out never marks the visitor signed in", () => {
    actionsFor(null).setActiveUser(null);

    expect(helpers.setActiveUserCookie).not.toHaveBeenCalled();
    expect(helpers.setSignedInMarker).not.toHaveBeenCalledWith(true);
  });

  it("on logout", () => {
    cookies.get.mockReturnValue("alice");
    actionsFor("alice").setActiveUser(null);

    expect(helpers.removeActiveUserCookie).toHaveBeenCalledTimes(1);
    expect(helpers.setSignedInMarker).toHaveBeenCalledWith(false);
    expect(cookies.remove).not.toHaveBeenCalled();
  });
});
