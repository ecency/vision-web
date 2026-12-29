import "@testing-library/jest-dom";
import { screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { createTestQueryClient, renderWithQueryClient } from "@/specs/test-utils";

const sideChain = vi.hoisted(() => ({ isLayer2Known: undefined as boolean | undefined }));
vi.mock("next/navigation", () => ({ useParams: () => ({ username: "alice" }) }));
vi.mock("@/core/global-store", () => ({
  useGlobalStore: (select: (s: { currency: string }) => unknown) => select({ currency: "usd" })
}));
vi.mock("@ecency/sdk/wallets", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk/wallets")),
  getAccountWalletListQueryOptions: () => ({ queryKey: ["list"], queryFn: () => ["HIVE", "LEO"] }),
  getAllTokensListQueryOptions: () => ({
    queryKey: ["all"],
    queryFn: () => ({ basic: ["HIVE"], external: [], layer2: [], ...sideChain })
  })
}));
vi.mock("@/app/(dynamicPages)/profile/[username]/wallet/_components/profile-wallet-tokens-list-item", () => ({
  ProfileWalletTokensListItem: ({ asset }: { asset: string }) => <div data-testid="token">{asset}</div>
}));

import { ProfileWalletTokensList } from "@/app/(dynamicPages)/profile/[username]/wallet/_components/profile-wallet-tokens-list";

const shown = async () => {
  const queryClient = createTestQueryClient();
  renderWithQueryClient(<ProfileWalletTokensList />, { queryClient });
  await waitFor(() => expect(queryClient.getQueryData(["all"])).toBeDefined());
  await screen.findByText("HIVE");
  return screen.getAllByTestId("token").map((row) => row.textContent);
};

beforeEach(() => void (sideChain.isLayer2Known = undefined));

it("keeps the tokens the account shows while the side chain does not answer", async () => {
  sideChain.isLayer2Known = false;
  expect(await shown()).toEqual(["HIVE", "LEO"]);
});

it("leaves out a token that the account does not hold", async () => {
  sideChain.isLayer2Known = true;
  expect(await shown()).toEqual(["HIVE"]);
});
