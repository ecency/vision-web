import "@testing-library/jest-dom";
import { screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { renderWithQueryClient } from "@/specs/test-utils";

const h = vi.hoisted(() => ({ tokens: [] as unknown[] }));
vi.mock("next/navigation", () => ({ useParams: () => ({ username: "alice" }) }));
vi.mock("@/core/hooks/use-active-account", () => ({
  useActiveAccount: () => ({ activeUser: { username: "alice" } })
}));
vi.mock("@/utils/user-token", () => ({ getAccessToken: () => "token", getLoginType: () => "key" }));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getAccountFullQueryOptions: () => ({
    queryKey: ["account"],
    queryFn: () => ({ name: "alice", profile: { tokens: h.tokens } })
  }),
  checkUsernameWalletsPendingQueryOptions: () => ({ queryKey: ["pending"], queryFn: () => ({ exist: false }) })
}));

import { ProfileWalletExternalBanner } from "@/app/(dynamicPages)/profile/[username]/wallet/_components/profile-wallet-external-banner";

it("the wallet opens for a profile with an empty entry in its tokens", async () => {
  h.tokens = [null, { symbol: "HIVE", type: "HIVE", meta: {} }];
  renderWithQueryClient(
    <>
      <ProfileWalletExternalBanner />
      <i>wallet</i>
    </>
  );
  await new Promise((r) => setTimeout(r, 30));
  expect(screen.getByText("wallet")).toBeInTheDocument();
});
