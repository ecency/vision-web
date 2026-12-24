import { act, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { makeQueryClient } from "@/core/react-query";

const chain = vi.hoisted(() => ({
  orders: [] as object[],
  client: undefined as unknown as { invalidateQueries: (filter: object) => void }
}));
const order = (orderid: number) => ({
  id: orderid,
  orderid,
  created: "2026-12-23T10:00:00",
  real_price: "0.21",
  sell_price: { base: "5.000 HIVE", quote: "1.050 HBD" }
});

vi.mock("@ecency/sdk", async (importOriginal) => {
  const read = (key: string, data: unknown) => () => ({ queryKey: [key], queryFn: async () => data });
  return {
    ...(await importOriginal<object>()),
    getMarketStatisticsQueryOptions: read("statistics", { lowest_ask: "0.21", highest_bid: "0.2" }),
    getOrderBookQueryOptions: read("book", { bids: [], asks: [] }),
    getTradeHistoryQueryOptions: read("trades", []),
    getAllHiveEngineTokensQueryOptions: read("tokens", []),
    getOpenOrdersQueryOptions: (user: string) => ({
      queryKey: ["open-orders", user],
      enabled: !!user,
      queryFn: async () => [...chain.orders]
    })
  };
});
// As the SDK does it: accepted, in a block 3 s later, the list is invalidated after 4 s.
vi.mock("@/api/sdk-mutations", () => ({
  useLimitOrderCreateMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useLimitOrderCancelMutation: () => ({
    isPending: false,
    mutateAsync: async () => {
      setTimeout(() => (chain.orders = []), 3000);
      setTimeout(() => chain.client.invalidateQueries({ queryKey: ["open-orders", "alice"] }), 4000);
    }
  })
}));
vi.mock("@/utils", async () => await vi.importActual<object>("@/utils"));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/" }));
vi.mock("@/features/shared/navbar", () => ({ Navbar: () => null }));
vi.mock("@/features/shared/feedback", () => ({ Feedback: () => null, error: vi.fn(), success: vi.fn() }));
vi.mock("@/app/market/limit/_components/market-chart", () => ({ default: () => null }));
vi.mock("@/app/market/limit/_components/token-selector", () => ({ MarketTokenSelector: () => null }));
vi.mock("@/app/market/limit/_engine", () => ({ EngineMarketSection: () => null }));
vi.mock("@/app/market/_components/hive-barter", () => ({ HiveBarter: () => null }));

import { MarketLimitPage } from "@/app/market/limit/_page";
import { MarketSwapActiveOrders } from "@/features/market/market-swap-form/market-swap-active-orders";

const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

describe.each([
  ["/market/limit", MarketLimitPage, 77],
  ["the swap page", MarketSwapActiveOrders, 977]
])("open orders on %s", (_name, View, id) => {
  let client: QueryClient;
  let view: ReturnType<typeof render>;
  const page = (isOpen: boolean) => (
    <QueryClientProvider client={client}>{isOpen && <View />}</QueryClientProvider>
  );

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.mocked(useActiveAccount).mockReturnValue({
      username: "alice",
      activeUser: { username: "alice" },
      account: { balance: "10.000 HIVE", hbd_balance: "10.000 HBD" }
    } as never);
    chain.orders = [order(id)];
    chain.client = client = makeQueryClient();
    view = render(page(true));
    await pass(1000);
  });
  afterEach(() => vi.useRealTimers());

  const cancelButton = () =>
    screen.queryByText("g.cancel") ?? document.querySelector(".market-swap-active-orders button");

  it("loses a cancelled one as soon as it is in a block, and still says that it worked", async () => {
    fireEvent.click(cancelButton()!);
    await pass(500);
    fireEvent.click(screen.getByText("g.continue"));
    await pass(5000);

    screen.getByText("market.transaction-succeeded");
    fireEvent.click(screen.getByText("g.finish"));
    await pass(500);
    expect(cancelButton()).toBeNull();
  });

  it("loses one that was filled while another page was open", async () => {
    view.rerender(page(false));
    chain.orders = [];
    await pass(61_000);
    view.rerender(page(true));
    await pass(500);
    expect(cancelButton()).toBeNull();
  });

  it.runIf(View === MarketLimitPage)("loses one that is filled while it is looked at", async () => {
    chain.orders = [];
    await pass(21_000);
    expect(cancelButton()).toBeNull();
  });

  it("gets one that was placed meanwhile", async () => {
    chain.orders = [order(id), order(id + 1)];
    chain.client.invalidateQueries({ queryKey: ["open-orders", "alice"] });
    await pass(500);
    expect(document.body.textContent!.match(/1\.050/g)).toHaveLength(2);
  });
});
