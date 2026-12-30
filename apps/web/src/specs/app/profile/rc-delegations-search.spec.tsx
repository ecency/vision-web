import "@testing-library/jest-dom";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { makeQueryClient } from "@/core/react-query";
import { renderWithQueryClient } from "@/specs/test-utils";
import type { FullAccount } from "@/entities";
import { RcDelegationsList } from "@/app/(dynamicPages)/profile/[username]/_components/rc-delegations-list";

const PAGES = [
  Array.from({ length: 3 }, (_, i) => ({ from: "alice", to: `ann${i}`, delegated_rc: 5 })),
  Array.from({ length: 3 }, (_, i) => ({ from: "alice", to: `bob${i}`, delegated_rc: 5 })),
  [{ from: "alice", to: "zed", delegated_rc: 5 }]
];

const node = vi.hoisted(() => ({ asked: 0, isDown: false }));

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
    retry: false,
    queryFn: ({ pageParam }: { pageParam: number }) => {
      node.asked++;
      if (node.isDown && pageParam > 0) throw new Error("down");
      return PAGES[pageParam];
    },
    getNextPageParam: (_last: unknown, pages: unknown[]) =>
      pages.length < PAGES.length ? pages.length : null
  })
}));

beforeEach(() => void Object.assign(node, { asked: 0, isDown: false }));

const searchForZed = async () => {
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
};

it("finds an account on any page of the list", async () => {
  await searchForZed();
  await waitFor(() => expect(screen.getByText("zed")).toBeInTheDocument());
  expect(screen.queryByText("ann0")).not.toBeInTheDocument();
});

it("does not ask for the next page over and over when it can not be read", async () => {
  node.isDown = true;
  await searchForZed();
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 200))));
  expect(node.asked).toBe(2);
});
