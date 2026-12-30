import { act, fireEvent, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithQueryClient } from "@/specs/test-utils";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
const h = vi.hoisted(() => ({ ecency: undefined as { name: string } | undefined }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/app/discover/@communities/_components/community-card", () => ({
  CommunityCard: () => null
}));
vi.mock("@/app/discover/@communities/_components/community-card-animated-client", () => ({
  default: () => null
}));
vi.mock("@/core/caches", () => ({ getCommunityCache: () => ({ queryKey: ["ecency"] }) }));
vi.mock("@/core/react-query", async () => ({
  ...(await vi.importActual<object>("@/core/react-query")),
  prefetchQuery: async () => h.ecency
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getCommunitiesQueryOptions: (sort: string, query: string) => ({
    queryKey: ["communities", sort, query],
    queryFn: async () => []
  })
}));

import { getQueryClient } from "@/core/react-query";
import { CommunitiesList } from "@/app/communities/_components/communities-list";

/** The page as the server renders it for an address. */
const page = (sort: string, query: string) => CommunitiesList({ sort, query });
const box = () => screen.getByRole<HTMLInputElement>("textbox");
const select = () => screen.getByRole<HTMLSelectElement>("combobox");
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const addresses = (fn: ReturnType<typeof vi.fn>) =>
  fn.mock.calls.map(([href]) => new URL(href, "https://x/communities").search);

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
});
afterEach(() => vi.useRealTimers());

it("says that a search has found nothing, though the community of Ecency is shown", async () => {
  h.ecency = { name: "hive-125125" };
  getQueryClient().setQueryData(["communities", "rank", "zzzz"], []);
  renderWithQueryClient(await page("rank", "zzzz"));
  expect(screen.getByText("communities.no-results")).toBeInTheDocument();

  getQueryClient().setQueryData(["communities", "rank", "eco"], [{ name: "hive-1" }]);
  renderWithQueryClient(await page("rank", "eco"));
  expect(screen.getAllByText("communities.no-results")).toHaveLength(1);
  h.ecency = undefined;
});

describe("search and sort of the communities", () => {
  it("an opened link stays as it is", async () => {
    renderWithQueryClient(await page("new", "photo"));
    await wait(3000);
    expect([...addresses(router.push), ...addresses(router.replace)]).toEqual([]);
    expect(box()).toHaveValue("photo");
    expect(select()).toHaveValue("new");
  });

  it("another sort keeps the search", async () => {
    renderWithQueryClient(await page("rank", "photo"));
    fireEvent.change(select(), { target: { value: "subs" } });
    await wait(3000);
    expect(addresses(router.push)).toEqual(["?q=photo&sort=subs"]);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("a search keeps the sort, and typing leaves nothing behind for the Back button", async () => {
    renderWithQueryClient(await page("new", ""));
    type("art & craft");
    await wait(3000);
    expect(addresses(router.replace)).toEqual(["?q=art+%26+craft&sort=new"]);
    expect(router.push).not.toHaveBeenCalled();
  });

  it("a sort chosen right after typing takes the typed text along", async () => {
    renderWithQueryClient(await page("rank", ""));
    type("photo");
    fireEvent.change(select(), { target: { value: "new" } });
    await wait(3000);
    expect(addresses(router.push)).toEqual(["?q=photo&sort=new"]);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("an emptied search is the plain list again", async () => {
    renderWithQueryClient(await page("rank", "photo"));
    type("");
    await wait(3000);
    expect(router.replace).toHaveBeenCalledWith("/communities");
  });

  it("shows what the Back button returns to, but keeps what is being typed", async () => {
    const { rerender } = renderWithQueryClient(await page("rank", "photo"));
    fireEvent.change(select(), { target: { value: "new" } });
    rerender(await page("new", "photo"));
    rerender(await page("rank", "photo"));
    expect(select()).toHaveValue("rank");

    type("cats");
    await wait(1500);
    type("cats and");
    rerender(await page("rank", "cats"));
    expect(box()).toHaveValue("cats and");
  });
});
