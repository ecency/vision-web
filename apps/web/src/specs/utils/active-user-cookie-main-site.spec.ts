// @vitest-environment-options {"url": "https://ecency.com/"}
import { beforeEach, describe, expect, it, vi } from "vitest";

const cookies = vi.hoisted(() => ({ set: vi.fn(), remove: vi.fn(), get: vi.fn() }));
vi.mock("js-cookie", () => ({ default: cookies }));

import { restoreActiveUser, setSignedInMarker } from "@/utils/active-user-cookie";

describe("on the main site, without passing a host", () => {
  beforeEach(() => vi.clearAllMocks());

  it("reads the page's own host", () => {
    expect(window.location.hostname).toBe("ecency.com");
    setSignedInMarker(true);

    expect(cookies.set).toHaveBeenCalledWith("ecy_s", "1", { expires: 365, domain: ".ecency.com", secure: true });
  });

  it("start-up with a saved account restores it", () => {
    const setActiveUser = vi.fn();
    restoreActiveUser("alice", setActiveUser);

    expect(setActiveUser).toHaveBeenCalledWith("alice");
    expect(cookies.remove).not.toHaveBeenCalled();
  });

  it.each([null, undefined, ""])("start-up with no saved account (%s) clears a leftover marker", (saved) => {
    const setActiveUser = vi.fn();
    restoreActiveUser(saved, setActiveUser);

    expect(setActiveUser).not.toHaveBeenCalled();
    expect(cookies.remove).toHaveBeenCalledWith("ecy_s", { domain: ".ecency.com", secure: true });
  });
});
