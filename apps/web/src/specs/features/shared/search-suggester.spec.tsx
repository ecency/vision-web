import { act, screen } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithQueryClient } from "@/specs/test-utils";

const nodes = vi.hoisted(() => ({
  /** What is asked for, with the ways to answer it. */
  accounts: new Map<string, { answer: (names: string[]) => void; fail: () => void }>()
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/trending",
  useRouter: () => ({ push: vi.fn() })
}));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
vi.mock("@/features/shared", () => ({
  UserAvatar: () => null,
  SuggestionList: ({ modeItems }: { modeItems: { items: { account?: string }[] }[] }) => (
    <p data-testid="list">
      {modeItems
        .flatMap(({ items }) => items)
        .map((item) => item.account ?? item)
        .join()}
    </p>
  )
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getTrendingTagsQueryOptions: () => ({
    queryKey: ["tags"],
    queryFn: async () => ["photography", "art"],
    initialPageParam: "",
    getNextPageParam: () => undefined
  }),
  getCommunitiesQueryOptions: (_: string, query: string) => ({
    queryKey: ["communities", query],
    queryFn: async () => []
  }),
  getAccountReputationsQueryOptions: (query: string) => ({
    queryKey: ["reputations", query],
    queryFn: () =>
      new Promise((resolve, reject) =>
        nodes.accounts.set(query, {
          answer: (names) => resolve(names.map((account) => ({ account, reputation: 1 }))),
          fail: () => reject(new Error("no node"))
        })
      )
  })
}));

import { SearchSuggester } from "@/features/shared/search-suggester";

const box = (value: string) => (
  <SearchSuggester value={value} changed={true}>
    <input />
  </SearchSuggester>
);
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const open = async () => {
  const { rerender } = renderWithQueryClient(box(""));
  await wait(500);
  /** Each letter comes `pause` ms after the one before it. */
  return async (texts: string[], pause = 500) => {
    for (const text of texts) {
      rerender(box(text));
      await wait(pause);
    }
  };
};
const answer = async (query: string, names: string[]) => {
  nodes.accounts.get(query)?.answer(names);
  await wait(10);
};
const list = () => screen.getByTestId("list").textContent;
const unhandled = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  nodes.accounts.clear();
  unhandled.mockClear();
  process.on("unhandledRejection", unhandled);
});
afterEach(() => {
  vi.useRealTimers();
  process.off("unhandledRejection", unhandled);
});

describe("suggestions of the search box", () => {
  it("are for the whole name, also when letters were typed during a request", async () => {
    const type = await open();
    await type(["@a", "@al", "@alice"]);
    await answer("a", ["anna"]);
    await answer("alice", ["alice", "alice2"]);
    expect(list()).toBe("alice,alice2");
  });

  it("stay when the answer for an earlier text comes last", async () => {
    const type = await open();
    await type(["ph", "photo"]);
    await answer("photo", ["photobob"]);
    await answer("ph", ["phil"]);
    expect(list()).toBe("#photography,photobob");
  });

  it("do not open for a box that was emptied meanwhile", async () => {
    const type = await open();
    await type(["ph", ""]);
    await answer("ph", ["phil"]);
    expect(list()).toBe("");
  });

  it("of an earlier text go when those for the new one could not be read", async () => {
    const type = await open();
    await type(["ph"]);
    await answer("ph", ["phil"]);
    expect(list()).toBe("#photography,phil");
    await type(["photo"]);
    nodes.accounts.get("photo")?.fail();
    await wait(10);
    expect(list()).toBe("#photography");
    expect(unhandled).not.toHaveBeenCalled();
  });

  it("are asked for once when a name is typed without a pause", async () => {
    const type = await open();
    await type(["@a", "@al", "@ali", "@alic", "@alice"], 80);
    await wait(500);
    expect([...nodes.accounts.keys()]).toEqual(["alice"]);
  });
});
