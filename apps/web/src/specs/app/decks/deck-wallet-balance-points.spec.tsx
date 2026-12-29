import { vi, describe, it, expect, beforeEach } from "vitest";
import React from "react";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { renderWithQueryClient } from "@/specs/test-utils";

// #2259: Ecency Points carry no fiat value, so the deck's Ecency tab shows the balance only.
const sdk = vi.hoisted(() => ({ getCurrencyTokenRate: vi.fn(async () => 0.002), isDown: false }));
const answer = vi.hoisted(() => (value: unknown) => () => {
  if (sdk.isDown) throw new Error("503");
  return value;
});

vi.mock("@/utils", async () => ({ ...(await vi.importActual<object>("@/utils")) }));
vi.mock("@/config", () => ({ EcencyConfigManager: { getConfigValue: () => true } }));
vi.mock("@/core/react-query", async () => ({
  ...(await vi.importActual<object>("@/core/react-query")),
  withFeatureFlag: (_flag: unknown, options: unknown) => options
}));
vi.mock("@/app/decks/_components/columns/generic-deck-column", () => ({
  GenericDeckColumn: ({ children }: { children: React.ReactNode }) => <div>{children}</div>
}));
vi.mock("@/app/decks/_components/deck-manager", () => ({
  DeckGridContext: React.createContext({ updateColumnIntervalMs: () => {} })
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getCurrencyTokenRate: sdk.getCurrencyTokenRate,
  getDynamicPropsQueryOptions: () => ({ queryKey: ["dp"], queryFn: () => ({}), staleTime: Infinity }),
  getPointsQueryOptions: (u: string) => ({
    queryKey: ["points", u],
    queryFn: answer({ points: "1000000.000", uPoints: "0.000" }),
    staleTime: Infinity
  }),
  getAccountFullQueryOptions: (u: string) => ({ queryKey: ["acc", u], queryFn: answer(null), staleTime: Infinity }),
  getConversionRequestsQueryOptions: (u: string) => ({ queryKey: ["conv", u], queryFn: () => [], staleTime: Infinity }),
  getAllHiveEngineTokensQueryOptions: () => ({ queryKey: ["he-all"], queryFn: () => [], staleTime: Infinity }),
  getHiveEngineTokensBalancesQueryOptions: (u: string) => ({ queryKey: ["he", u], queryFn: answer([]), staleTime: Infinity })
}));

import { DeckWalletBalanceColumn } from "@/app/decks/_components/columns/deck-wallet-balance-column";
import type { UserDeckGridItem } from "@/app/decks/_components/types";

const settings: UserDeckGridItem["settings"] = { username: "alice", updateIntervalMs: 60000, contentType: "wb" };

describe("deck wallet balance column, Ecency tab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sdk.isDown = false;
  });

  it("shows the Points balance and no estimated fiat value", async () => {
    renderWithQueryClient(
      <DeckWalletBalanceColumn id="c1" settings={settings} />
    );
    expect(await screen.findByText(/1,000,000/)).toBeInTheDocument();
    expect(screen.getByText("points.title")).toBeInTheDocument();
    expect(screen.queryByText("wallet.estimated-points")).toBeNull();
    expect(sdk.getCurrencyTokenRate).not.toHaveBeenCalled();
  });

  it("shows no zero for what could not be read", async () => {
    sdk.isDown = true;
    renderWithQueryClient(<DeckWalletBalanceColumn id="c1" settings={settings} />);
    const values = () => [...document.querySelectorAll(".value.loaded")].map((x) => x.textContent);
    await waitFor(() => expect(values()).toEqual(["-"]));
    fireEvent.click(screen.getByText("decks.columns.balance-tab-hive"));
    await waitFor(() => expect(values()).toEqual(["-", "-", "-", "-", "-"]));
    fireEvent.click(screen.getByText("decks.columns.balance-tab-engine"));
    await waitFor(() => expect(values()).toEqual(["-"]));
  });
});
