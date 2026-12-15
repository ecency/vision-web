import { beforeEach, describe, expect, it, vi } from "vitest";

const cookies = vi.hoisted(() => ({ set: vi.fn(), remove: vi.fn(), get: vi.fn() }));
vi.mock("js-cookie", () => ({ default: cookies }));

import { removeActiveUserCookie, setActiveUserCookie, setSignedInMarker } from "@/utils/active-user-cookie";

describe("active user cookies", () => {
  beforeEach(() => vi.clearAllMocks());

  it("active_user stays host-only, exactly as before", () => {
    setActiveUserCookie("alice");
    removeActiveUserCookie();

    expect(cookies.set).toHaveBeenCalledWith("active_user", "alice", { expires: 365 });
    expect(cookies.remove).toHaveBeenCalledWith("active_user");
  });

  it("on the main site the marker is shared, secure and carries no account data", () => {
    setSignedInMarker(true, "ecency.com");

    expect(cookies.set).toHaveBeenCalledWith("ecy_s", "1", { expires: 365, domain: ".ecency.com", secure: true });
  });

  it("on the main site signing out removes the marker with the same attributes", () => {
    setSignedInMarker(false, "ecency.com");

    expect(cookies.remove).toHaveBeenCalledWith("ecy_s", { domain: ".ecency.com", secure: true });
  });

  it.each(["www.ecency.com", "alpha.ecency.com", "localhost", "blog.example.org", "ecency.com.evil.io", "xecency.com"])(
    "on %s the marker is never touched",
    (host) => {
      setSignedInMarker(true, host);
      setSignedInMarker(false, host);

      expect(cookies.set).not.toHaveBeenCalled();
      expect(cookies.remove).not.toHaveBeenCalled();
    }
  );

  it("without a host argument it uses the page's host (jsdom: localhost, so nothing)", () => {
    expect(window.location.hostname).toBe("localhost");
    setSignedInMarker(true);

    expect(cookies.set).not.toHaveBeenCalled();
  });
});
