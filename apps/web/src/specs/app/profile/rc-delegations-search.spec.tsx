import "@testing-library/jest-dom";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { makeQueryClient } from "@/core/react-query";
import { renderWithQueryClient } from "@/specs/test-utils";
import type { FullAccount } from "@/entities";
import { RcDelegationsList } from "@/app/(dynamicPages)/profile/[username]/_components/rc-delegations-list";

const PAGES = [
  Array.from({ length: 3 }, (_, i) => ({ from: "alice", to: `ann${i}`, delegated_rc: 5 })),
  Array.from({ length: 3 }, (_, i) => ({ from: "alice", to: `bob${i}`, delegated_rc: 5 })),
  [{ from: "alice", to: "zed", delegated_rc: 5 }]
];

vi.mock("@/utils", async () => ({ ...(await vi.importActual<object>("@/utils")) }));
vi.mock("@/api/sdk-mutations", () => ({ useDelegateRcMutation: () => ({}) }));
vi.mock("@/features/shared", () => ({
  LinearProgress: () => null,
  ProfileLink: ({ children }: { children: React.ReactNode }) => children,
  UserAvatar: () => null,
  error: vi.fn()
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getIncomingRcQueryOptions: () => ({ queryKey: ["spec", "in"], queryFn: () => ({ list: [] }) }),
  getOutgoingRcDelegationsInfiniteQueryOptions: () => ({
    queryKey: ["spec", "out"],
    initialPageParam: 0,
    queryFn: ({ pageParam }: { pageParam: number }) => PAGES[pageParam],
    getNextPageParam: (_last: unknown, pages: unknown[]) =>
      pages.length < PAGES.length ? pages.length : null
  })
}));

it("finds an account on any page of the list", async () => {
  renderWithQueryClient(
    <RcDelegationsList
      listMode="out"
      account={{ name: "alice" } as FullAccount}
      showDelegation={vi.fn()}
      setToFromList={vi.fn()}
      setAmountFromList={vi.fn()}
      confirmDelete={vi.fn()}
      setDelegateeData={vi.fn()}
      setShowDelegationsList={vi.fn()}
    />,
    { queryClient: makeQueryClient() }
  );
  await screen.findByText("ann0");
  expect(screen.queryByText("zed")).not.toBeInTheDocument();

  fireEvent.change(screen.getByPlaceholderText("search list"), { target: { value: "zed" } });
  await waitFor(() => expect(screen.getByText("zed")).toBeInTheDocument());
  expect(screen.queryByText("ann0")).not.toBeInTheDocument();
});
