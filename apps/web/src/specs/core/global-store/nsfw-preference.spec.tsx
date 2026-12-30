import React, { act } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as ls from "@/utils/local-storage";

vi.mock("@/core/sentry/lazy-sentry", () => ({ sentry: { setUser: vi.fn() } }));
vi.mock("@/features/shared/feedback", () => ({ success: vi.fn() }));

/** The store of a page that was just opened, before the account is restored. */
async function openPage() {
  vi.resetModules();
  const { useGlobalStore } = await import("@/core/global-store");
  return useGlobalStore;
}

describe("the choice to see sensitive posts", { timeout: 60_000 }, () => {
  beforeEach(() => {
    localStorage.clear();
    for (const name of ["alice", "bob"]) ls.set(`user_${name}`, "x");
  });

  it("is there again on the next page, until it is taken back", async () => {
    let page = (await openPage()).getState;
    page().setActiveUser("alice");
    page().setNsfw("1");
    expect(page().nsfw).toBe(true);

    page = (await openPage()).getState;
    page().setActiveUser("alice");
    expect(page().nsfw).toBe(true);
    page().setNsfw("0");

    page = (await openPage()).getState;
    page().setActiveUser("alice");
    expect(page().nsfw).toBe(false);
  });

  it("is that of the account, not of everybody who uses the browser", async () => {
    const page = (await openPage()).getState;
    page().setActiveUser("alice");
    page().setNsfw("1");

    page().setActiveUser("bob");
    expect(page().nsfw).toBe(false);
    page().setActiveUser("alice");
    expect(page().nsfw).toBe(true);
    page().setActiveUser(null);
    expect(page().nsfw).toBe(false);
  });

  it("does not make the first render differ from that of the server", async () => {
    const first = (await openPage()).getState;
    first().setActiveUser("alice");
    first().setNsfw("1");

    const useStore = await openPage();
    const Post = () => <p>{useStore((s) => s.nsfw) ? "picture" : "cover"}</p>;
    const container = document.createElement("div");
    container.innerHTML = renderToString(<Post />);
    expect(container.textContent).toBe("cover");

    const onRecoverableError = vi.fn();
    useStore.getState().setActiveUser("alice");
    await act(async () => void hydrateRoot(container, <Post />, { onRecoverableError }));
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(container.textContent).toBe("picture");
  });
});
