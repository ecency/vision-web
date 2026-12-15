import { beforeEach, describe, expect, it, vi } from "vitest";

const cookies = vi.hoisted(() => ({ set: vi.fn(), remove: vi.fn(), get: vi.fn() }));
vi.mock("js-cookie", () => ({ default: cookies }));

import { removeActiveUserCookie, setActiveUserCookie } from "@/utils/active-user-cookie";

describe("active user cookies", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(["ecency.com", "www.ecency.com"])("on %s also writes the shared signed-in marker", (host) => {
    setActiveUserCookie("alice", host);

    // active_user itself stays host-only, exactly as before
    expect(cookies.set).toHaveBeenCalledWith("active_user", "alice", { expires: 365 });
    // the marker carries no account data
    expect(cookies.set).toHaveBeenCalledWith("ecy_s", "1", { expires: 365, domain: ".ecency.com" });
    expect(cookies.set).toHaveBeenCalledTimes(2);
  });

  it.each(["alpha.ecency.com", "localhost", "blog.example.org", "ecency.com.evil.io", "xecency.com", undefined])(
    "on %s writes only active_user, as before",
    (host) => {
      setActiveUserCookie("alice", host);

      expect(cookies.set).toHaveBeenCalledTimes(1);
      expect(cookies.set).toHaveBeenCalledWith("active_user", "alice", { expires: 365 });
    }
  );

  it("logout on the main site removes active_user and the marker", () => {
    removeActiveUserCookie("ecency.com");

    expect(cookies.remove).toHaveBeenCalledWith("active_user");
    expect(cookies.remove).toHaveBeenCalledWith("ecy_s", { domain: ".ecency.com" });
    expect(cookies.remove).toHaveBeenCalledTimes(2);
  });

  it("logout elsewhere removes only active_user, leaving the main site's marker alone", () => {
    removeActiveUserCookie("alpha.ecency.com");

    expect(cookies.remove).toHaveBeenCalledTimes(1);
    expect(cookies.remove).toHaveBeenCalledWith("active_user");
  });
});
