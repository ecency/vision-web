import React from "react";
import { fireEvent, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  cleanupModalContainers,
  createTestQueryClient,
  renderWithQueryClient,
  setupModalContainers
} from "@/specs/test-utils";

vi.mock("@/utils", async () => ({ ...(await vi.importActual<object>("@/utils")) }));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getDynamicPropsQueryOptions: () => ({
    queryKey: ["props"],
    queryFn: async () => ({ hivePerMVests: 600 })
  }),
  getHivePowerDelegatingsQueryOptions: () => ({ queryKey: ["received"], queryFn: async () => [] })
}));
vi.mock("@/features/shared", () => ({
  LinearProgress: () => null,
  ProfileLink: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  UserAvatar: () => null
}));

import { ReceivedVesting } from "@/app/(dynamicPages)/profile/[username]/wallet/(token)/hp/_components/received-vesting-dialog";

beforeEach(setupModalContainers);
afterEach(cleanupModalContainers);

it("finds a delegator on every page of the list", () => {
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(["props"], { hivePerMVests: 600 });
  queryClient.setQueryData(
    ["received"],
    Array.from({ length: 20 }, (_, i) => ({
      delegator: `user${i + 1}`,
      vesting_shares: "1000.000000 VESTS"
    }))
  );
  renderWithQueryClient(<ReceivedVesting username="alice" show={true} setShow={vi.fn()} />, {
    queryClient
  });
  const search = screen.getByPlaceholderText("friends.search-placeholder");
  expect(screen.queryByText("user19")).toBeNull();

  fireEvent.change(search, { target: { value: "user19" } });
  expect(screen.getByText("user19")).toBeInTheDocument();
  // One match has no second page.
  expect(screen.queryByRole("button", { name: "2" })).toBeNull();

  // A search from a later page starts at the first page of its matches.
  fireEvent.change(search, { target: { value: "" } });
  fireEvent.click(screen.getByText("3"));
  expect(screen.getByText("user19")).toBeInTheDocument();
  fireEvent.change(search, { target: { value: "user2" } });
  expect(screen.getByText("user2")).toBeInTheDocument();
  expect(screen.getByText("user20")).toBeInTheDocument();
});
