import "@testing-library/jest-dom";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import React, { useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The address bar: `go` is a navigation that has arrived, `push` only asks for one.
const nav = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  let params = new URLSearchParams();
  return {
    href: "/@alice/posts",
    push: vi.fn(),
    params: () => params,
    go(href: string) {
      nav.href = href;
      params = new URLSearchParams(href.split("?")[1] ?? "");
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    }
  };
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push }),
  usePathname: () => useSyncExternalStore(nav.subscribe, () => nav.href.split("?")[0]),
  useSearchParams: () => useSyncExternalStore(nav.subscribe, nav.params)
}));
const copy = vi.hoisted(() => vi.fn());
vi.mock("react-use", async () => ({
  ...(await vi.importActual<object>("react-use")),
  useCopyToClipboard: () => [{}, copy]
}));
vi.mock("@/features/shared", async () => ({
  ...(await vi.importActual<object>("@/features/shared/search-box")),
  LinearProgress: () => <p>typing</p>
}));

import { ProfileSearch } from "@/app/(dynamicPages)/profile/[username]/_components/profile-search";

const box = () => screen.getByRole<HTMLInputElement>("textbox");
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const go = (href: string) => act(() => nav.go(href));
/** Where the page was asked to go, the last of them open. */
const pushed = () => nav.push.mock.calls.map(([href]) => href.replace("/?", "?"));

describe("the search box of a profile", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    nav.push.mockReset();
    nav.go("/@alice/posts");
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  const searchFor = (value: string) => {
    render(<ProfileSearch username="alice" />);
    type(value);
    wait(3000);
    expect(pushed()).toEqual([`/@alice/posts?query=${value}`]);
    go(`/@alice/posts?query=${value}`);
    nav.push.mockReset();
  };

  it("stays left when the reader goes back", () => {
    searchFor("travel");
    go("/@alice/posts");
    wait(10000);
    expect(pushed()).toEqual([]);
    expect(box()).toHaveValue("");
  });

  it("can be copied as an address that opens the same search", () => {
    nav.go("/@alice/comments");
    render(<ProfileSearch username="alice" />);
    type("two words");
    fireEvent.click(screen.getByRole("button"));
    expect(copy).toHaveBeenCalledWith("https://ecency.com/@alice/comments?query=two%20words");
  });

  it.each(["comments", "wallet"])("does not follow the reader to %s", (section) => {
    searchFor("travel");
    go(`/@alice/${section}`);
    wait(10000);
    expect(pushed()).toEqual([]);
    go("/@alice/posts");
    expect(box()).toHaveValue("");
  });

  it("is dropped with the text when the reader leaves before it started", () => {
    render(<ProfileSearch username="alice" />);
    type("travel");
    wait(1000);
    go("/@alice/comments");
    expect(screen.queryByText("typing")).toBeNull();
    wait(10000);
    expect(pushed()).toEqual([]);
    expect(box()).toHaveValue("");
  });

  it("opens with the text of the address and does not ask for it again", () => {
    nav.go("/@alice/posts?query=travel");
    render(<ProfileSearch username="alice" />);
    expect(box()).toHaveValue("travel");
    wait(10000);
    expect(pushed()).toEqual([]);
  });

  it("keeps what is typed on while the results are on their way", () => {
    render(<ProfileSearch username="alice" />);
    type("tra");
    wait(3000);
    type("travel");
    wait(1000);
    go("/@alice/posts?query=tra");
    expect(box()).toHaveValue("travel");
    wait(2000);
    expect(pushed()).toEqual(["/@alice/posts?query=tra", "/@alice/posts?query=travel"]);
  });

  it("is left by an empty box, also while the results are on their way", () => {
    render(<ProfileSearch username="alice" />);
    type("tea & cake");
    wait(3000);
    type("");
    wait(3000);
    expect(pushed()).toEqual(["/@alice/posts?query=tea%20%26%20cake", "/@alice/posts"]);
  });
});
