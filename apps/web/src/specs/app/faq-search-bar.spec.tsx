import { act, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ query: "", push: vi.fn(), replace: vi.fn(), copied: vi.fn() }));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(nav.query),
  useRouter: () => ({ push: nav.push, replace: nav.replace })
}));
vi.mock("@/features/shared", () => ({ success: vi.fn() }));
vi.mock("@/utils/clipboard", () => ({ clipboard: nav.copied }));
vi.mock("@/core/global-store", () => ({ useGlobalStore: () => "de-DE" }));

import { FaqSearchBar } from "@/app/(staticPages)/faq/_components/faq-search-bar";

const open = (query: string) => {
  nav.query = query;
  render(<FaqSearchBar />);
};
const box = () => screen.getByRole("textbox") as HTMLInputElement;
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const settle = async () => act(async () => void (await vi.advanceTimersByTimeAsync(1000)));
/** Where the page went, whichever way. */
const visits = () => [...nav.push.mock.calls, ...nav.replace.mock.calls].map(([url]) => url);

describe("FAQ search", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
  });
  afterEach(() => vi.useRealTimers());

  it("keeps the search and the language of a shared link", async () => {
    open("q=lost%20keys&lang=de");
    await settle();
    expect(box().value).toBe("lost keys");
    expect(visits()).toEqual([]);

    type("fees & rewards");
    await settle();
    expect(visits()).toEqual(["?q=fees+%26+rewards&lang=de"]);
  });

  it("does nothing before something is typed", async () => {
    open("");
    await settle();
    expect(visits()).toEqual([]);
  });

  it("shows all articles again when the text is removed", async () => {
    open("q=keys&lang=de");
    type("");
    await settle();
    expect(visits()).toEqual(["?lang=de"]);
  });

  it("copies a link that opens the same search", () => {
    open(`q=${encodeURIComponent("fees & rewards")}`);
    fireEvent.click(screen.getByRole("button"));
    expect(new URL(nav.copied.mock.calls[0][0]).searchParams.get("q")).toBe("fees & rewards");
  });
});
