import { fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { expect, it, vi } from "vitest";
import type { WaveEntry } from "@/entities";

const { router, setSelectedTag } = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn(), back: vi.fn() },
  setSelectedTag: vi.fn()
}));

vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/waves/alice/p",
  useSearchParams: () => new URLSearchParams()
}));
vi.mock("react-use/lib/useMount", () => ({ default: () => {} }));
vi.mock("@/core/global-store", () => ({ useGlobalStore: () => false }));
vi.mock("@/core/caches", () => ({
  EcencyEntriesCacheManagement: { getEntryQuery: (entry: unknown) => ({ entry }) }
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ entry }: { entry?: unknown }) => ({ data: entry })
}));
vi.mock("@ecency/sdk", () => ({ getPostTipsQueryOptions: () => ({}) }));
vi.mock("@/app/waves/_hooks", () => ({ useWaveImageGrid: () => {} }));
vi.mock("@/app/waves/_context", () => ({ useOptionalWavesTagFilter: () => ({ setSelectedTag }) }));
vi.mock("@/app/waves/_components/waves-list-item-header", () => ({ WavesListItemHeader: () => null }));
vi.mock("@/features/waves", () => ({ WaveActions: () => null, WaveForm: () => null }));
vi.mock("@/features/polls", () => ({ PollWidget: () => null, useEntryPollExtractor: () => undefined }));
vi.mock("@/features/shared", () => ({
  PostContentRenderer: ({ onTagClick }: { onTagClick: (tag: string) => void }) => (
    <button onClick={() => onTagClick("c++")}>#c++</button>
  )
}));
vi.mock("@ui/modal", () => ({ Modal: () => null, ModalHeader: () => null }));

import { WaveViewDetails } from "@/app/waves/[author]/[permlink]/_components/wave-view-details";

it("opens the waves of a tag with one navigation that keeps the tag", () => {
  const wave = { author: "alice", permlink: "p", body: "#c++", json_metadata: {} };
  render(<WaveViewDetails entry={wave as unknown as WaveEntry} />);
  fireEvent.click(screen.getByText("#c++"));

  expect(router.push.mock.calls).toEqual([["/waves?tag=c%2B%2B"]]);
  expect(router.replace).not.toHaveBeenCalled();
  expect(setSelectedTag).not.toHaveBeenCalled();
});
