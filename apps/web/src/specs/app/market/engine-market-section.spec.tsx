import "@testing-library/jest-dom";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { createTestQueryClient, renderWithQueryClient } from "@/specs/test-utils";
import { QueryClientProvider } from "@tanstack/react-query";

const PRICES: Record<string, string> = { LEO: "0.5", BEE: "3" };

vi.mock("@/utils", async () => ({ ...(await vi.importActual<object>("@/utils")) }));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>("@ecency/sdk")),
  getHiveEngineTokensMetadataQueryOptions: (s: string[]) => ({
    queryKey: ["meta", ...s],
    queryFn: async () => [{ symbol: s[0], precision: 8 }]
  }),
  getHiveEngineTokensBalancesQueryOptions: () => ({ queryKey: ["balances"], queryFn: async () => [] }),
  getHiveEngineOrderBook: async (symbol: string) => ({
    buy: [{ txId: "b", price: PRICES[symbol], quantity: "10" }],
    sell: [{ txId: "s", price: PRICES[symbol], quantity: "10" }]
  }),
  getHiveEngineTradeHistory: async () => [],
  getHiveEngineOpenOrders: async () => []
}));
vi.mock("@/features/wallet", () => ({ WalletOperationsDialog: () => null }));
vi.mock("@/api/sdk-mutations", () => ({
  useEngineMarketOrderMutation: () => ({ mutateAsync: vi.fn(), isPending: false })
}));

import { EngineMarketSection } from "@/app/market/limit/_engine";

describe("EngineMarketSection", () => {
  beforeEach(() => {
    vi.mocked(useActiveAccount).mockReturnValue({ username: "alice" } as unknown as ReturnType<
      typeof useActiveAccount
    >);
  });

  it("does not carry a price or quantity over to another token", async () => {
    const queryClient = createTestQueryClient();
    const section = (symbol: string) => (
      <QueryClientProvider client={queryClient}>
        <EngineMarketSection symbol={symbol} tokensLoading={false} />
      </QueryClientProvider>
    );
    const { rerender, container } = renderWithQueryClient(section("LEO"));
    const forms = () => Array.from(container.querySelectorAll("form"));
    const inputs = (i: number) => Array.from(forms()[i].querySelectorAll("input"));
    await waitFor(() => expect(+inputs(0)[0].value).toBe(0.5));
    await waitFor(() => expect(+inputs(1)[0].value).toBe(0.5));
    for (const i of [0, 1]) {
      fireEvent.change(inputs(i)[0], { target: { value: "0.7" } });
      fireEvent.change(inputs(i)[1], { target: { value: "25" } });
      expect(+inputs(i)[1].value).toBe(25);
    }

    rerender(section("BEE"));
    await screen.findAllByText(/BEE/);
    for (const i of [0, 1]) {
      await waitFor(() => expect(+inputs(i)[0].value).toBe(3));
      expect(inputs(i)[1].value).toBe("");
    }
  });
});
