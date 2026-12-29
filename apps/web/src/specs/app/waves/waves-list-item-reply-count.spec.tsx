import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { mockEntry, mockFullAccount, renderWithQueryClient } from "@/specs/test-utils";
import type { WaveEntry } from "@/entities";

const { send: sendReply, readPromoted } = vi.hoisted(() => ({
  send: vi.fn(),
  readPromoted: vi.fn(async (): Promise<unknown[]> => [])
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/waves"
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getPromotedPostsQuery: () => ({ queryKey: ["promoted"], queryFn: readPromoted, retry: false }),
  validatePostCreating: vi.fn(async () => true)
}));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils")),
  random: vi.fn(),
  getAccessToken: vi.fn(() => "mock-token")
}));
vi.mock("react-in-viewport", () => ({ useInViewport: () => ({ inViewport: false }) }));
vi.mock("@/core/global-store", () => ({ useGlobalStore: () => true }));
vi.mock("@/api/mutations", () => ({ useCollectPageViewEvent: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/api/sdk-mutations", () => ({ useCommentMutation: () => ({ mutateAsync: sendReply }) }));
vi.mock("@/api/threespeak-embed/link-after-broadcast", () => ({ linkThreeSpeakEmbed: vi.fn() }));
vi.mock("@/app/waves/_hooks", () => ({
  useMutedUsers: () => ({ data: [] }),
  useWaveImageGrid: () => {}
}));
vi.mock("@/app/waves/_context", () => ({ useOptionalWavesTagFilter: () => null }));
vi.mock("@/app/waves/_components/waves-list-item-header", () => ({ WavesListItemHeader: () => null }));
vi.mock("@/features/polls", async () => ({
  PollsContext: (await import("react")).createContext({}),
  PollWidget: () => null,
  useEntryPollExtractor: () => undefined
}));
vi.mock("@/features/shared", () => ({ PostContentRenderer: () => null, info: vi.fn() }));
vi.mock("@/features/waves", () => ({
  WaveActions: ({ entry }: { entry: WaveEntry }) => <b data-testid="count">{entry.children}</b>,
  WaveForm: () => null
}));
vi.mock("@ui/modal", () => ({ Modal: () => null, ModalHeader: () => null }));

import { WavesListItem } from "@/app/waves/_components/waves-list-item";
import { useWavesApi } from "@/features/waves/components/wave-form/api/use-waves-api";
import { EcencyEntriesCacheManagement } from "@/core/caches";
import { makeQueryClient } from "@/core/react-query";

const row = mockEntry({ author: "bob", permlink: "w1", children: 2 }) as unknown as WaveEntry;

/** A row of the list and the form that answers it. It stays as it is until the list is read again. */
const Card = ({ item }: { item: WaveEntry }) => {
  const { mutateAsync } = useWavesApi();
  return (
    <>
      <WavesListItem item={item} i={0} />
      <button onClick={() => mutateAsync({ entry: item, raw: "nice", isReply: true })}>reply</button>
    </>
  );
};
const open = () => {
  const queryClient = makeQueryClient();
  return { queryClient, ...renderWithQueryClient(<Card item={row} />, { queryClient }) };
};
const send = () => act(async () => void fireEvent.click(screen.getByText("reply")));
const count = () => screen.getByTestId("count").textContent;

beforeEach(() => {
  sendReply.mockReset();
  vi.mocked(useActiveAccount).mockReturnValue({
    username: "alice",
    activeUser: { username: "alice" },
    account: mockFullAccount({ name: "alice" }),
    isLoading: false
  } as any);
});

it("counts every reply sent from the card", async () => {
  open();
  expect(count()).toBe("2");
  await send();
  await waitFor(() => expect(count()).toBe("3"));
  await send();
  await waitFor(() => expect(count()).toBe("4"));
});

it("counts a reply once when the wave was read again before the answer came", async () => {
  const { queryClient } = open();
  sendReply.mockImplementation(async () =>
    EcencyEntriesCacheManagement.updateEntryQueryData([{ ...row, children: 3 }], queryClient)
  );
  await send();
  await waitFor(() => expect(count()).not.toBe("2"));
  expect(count()).toBe("3");
});

it.each([
  ["the list", (view: ReturnType<typeof open>) => view.rerender(<Card item={{ ...row, children: 1 }} />)],
  [
    "the wave",
    ({ queryClient }: ReturnType<typeof open>) =>
      act(async () => EcencyEntriesCacheManagement.updateEntryQueryData([{ ...row, children: 1 }], queryClient))
  ]
])("goes down when %s was read again after a reply was deleted, and counts on from there", async (_what, readAgain) => {
  const view = open();
  await readAgain(view);
  await waitFor(() => expect(count()).toBe("1"));
  await send();
  await waitFor(() => expect(count()).not.toBe("1"));
  expect(count()).toBe("2");
});

it("counts on from the replies of others that only the list opened now has", async () => {
  const { rerender } = open();
  rerender(<></>);
  rerender(<Card item={{ ...row, children: 7 }} />);
  expect(count()).toBe("7");
  await send();
  await waitFor(() => expect(count()).not.toBe("7"));
  expect(count()).toBe("8");
});

it("shows the replies of others when the list was read again, and counts on from there", async () => {
  const view = open();
  view.rerender(<Card item={{ ...row, children: 7 }} />);
  expect(count()).toBe("7");
  await send();
  await waitFor(() => expect(count()).toBe("8"));
});

it("does not ask for the promoted waves again with every new row when they could not be read", async () => {
  readPromoted.mockReset().mockRejectedValue(new Error("not now"));
  const { rerender } = open();
  await waitFor(() => expect(readPromoted).toHaveBeenCalledTimes(1));
  await act(async () => {});
  rerender(
    <>
      <Card item={row} />
      <Card item={{ ...row, permlink: "w2" }} />
      <Card item={{ ...row, permlink: "w3" }} />
    </>
  );
  await act(async () => {});
  expect(readPromoted).toHaveBeenCalledTimes(1);
  readPromoted.mockReset().mockResolvedValue([]);
});
