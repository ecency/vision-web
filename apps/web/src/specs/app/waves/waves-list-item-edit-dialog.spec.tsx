import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { mockEntry, renderWithQueryClient } from "@/specs/test-utils";
import type { WaveEntry } from "@/entities";

const push = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => "/waves" }));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<object>("@ecency/sdk")),
  getPromotedPostsQuery: () => ({ queryKey: ["promoted"], queryFn: async () => [], retry: false })
}));
vi.mock("@/utils", async () => vi.importActual<object>("@/utils"));
vi.mock("react-in-viewport", () => ({ useInViewport: () => ({ inViewport: false }) }));
vi.mock("@/core/global-store", () => ({ useGlobalStore: () => true }));
vi.mock("@/api/mutations", () => ({ useCollectPageViewEvent: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/app/waves/_hooks", () => ({
  useMutedUsers: () => ({ data: [] }),
  useWaveImageGrid: () => {}
}));
vi.mock("@/app/waves/_context", () => ({ useOptionalWavesTagFilter: () => null }));
vi.mock("@/app/waves/_components/waves-list-item-header", () => ({
  WavesListItemHeader: () => null
}));
vi.mock("@/features/polls", async () => ({
  PollsContext: (await import("react")).createContext({}),
  PollWidget: () => null,
  useEntryPollExtractor: () => undefined
}));
vi.mock("@/features/shared", () => ({ PostContentRenderer: () => <p>the wave</p>, info: vi.fn() }));
vi.mock("@/features/waves", () => ({
  WaveActions: ({ onEdit }: { onEdit: () => void }) => <button onClick={onEdit}>edit</button>,
  WaveForm: () => <p>the form</p>
}));

import { WavesListItem } from "@/app/waves/_components/waves-list-item";

const row = mockEntry({ author: "bob", permlink: "w1" }) as unknown as WaveEntry;

beforeEach(() => push.mockReset());

it("opens the wave with a click or a key on its card", () => {
  renderWithQueryClient(<WavesListItem item={row} i={0} />);
  fireEvent.click(screen.getByText("the wave"));
  fireEvent.keyDown(screen.getByRole("link"), { key: "Enter" });
  expect(push).toHaveBeenCalledTimes(2);
});

it.each([
  ["Enter in", (dialog: HTMLElement) => fireEvent.keyDown(dialog, { key: "Enter" })],
  ["a space in", (dialog: HTMLElement) => fireEvent.keyDown(dialog, { key: " " })],
  ["a click beside", (dialog: HTMLElement) => fireEvent.click(dialog.parentElement!)]
])("stays on the page after %s the dialog that edits it", async (_what, act_) => {
  renderWithQueryClient(<WavesListItem item={row} i={0} />);
  fireEvent.click(screen.getByText("edit"));
  const dialog = await screen.findByRole("dialog", { name: "waves.edit-wave" });
  await waitFor(() => expect(dialog).toHaveFocus());

  await act(async () => void act_(dialog));
  expect(push).not.toHaveBeenCalled();
});
