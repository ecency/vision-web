import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import React from "react";
import { expect, it, vi } from "vitest";
import { useActiveAccount } from "@/core/hooks/use-active-account";
import { mockEntry, mockFullAccount, renderWithQueryClient } from "@/specs/test-utils";
import type { WaveEntry } from "@/entities";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/waves"
}));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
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
vi.mock("@/api/sdk-mutations", () => ({ useCommentMutation: () => ({ mutateAsync: vi.fn() }) }));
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

it("counts every reply sent from the card", async () => {
  vi.mocked(useActiveAccount).mockReturnValue({
    username: "alice",
    activeUser: { username: "alice" },
    account: mockFullAccount({ name: "alice" }),
    isLoading: false
  } as any);
  // The row of the list. It stays as it is until the list is read again.
  const row = mockEntry({ author: "bob", permlink: "w1", children: 2 }) as unknown as WaveEntry;
  const Reply = () => {
    const { mutateAsync } = useWavesApi();
    return <button onClick={() => mutateAsync({ entry: row, raw: "nice", isReply: true })}>reply</button>;
  };
  renderWithQueryClient(
    <>
      <WavesListItem item={row} i={0} />
      <Reply />
    </>,
    { queryClient: new QueryClient({ defaultOptions: { queries: { enabled: false } } }) }
  );
  const send = () => act(async () => void fireEvent.click(screen.getByText("reply")));
  const count = () => screen.getByTestId("count").textContent;

  expect(count()).toBe("2");
  await send();
  await waitFor(() => expect(count()).toBe("3"));
  await send();
  await waitFor(() => expect(count()).toBe("4"));
});
