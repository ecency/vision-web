import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ShortsFeedEntry } from "@ecency/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockEntry } from "@/specs/test-utils";

const store = { nsfw: false };
vi.mock("@/core/global-store", () => ({
  useGlobalStore: (selector: (s: typeof store) => unknown) => selector(store)
}));
vi.mock("@/features/shared", () => ({
  EntryTipBtn: () => null,
  UserAvatar: () => null,
  ProfileLink: ({ children }: any) => <>{children}</>
}));
vi.mock("@/features/pro", () => ({ ProBadge: () => null }));
vi.mock("@/app/waves/_components/reel-video", () => ({ ReelVideo: () => <b>player</b> }));
vi.mock("@/app/waves/_components/reel-vote-button", () => ({ ReelVoteButton: () => null }));

import { WavesReelItem } from "@/app/waves/_components/waves-reel-item";

const THUMB = "https://images.test/thumb.jpg";
const reel = (over: object = {}) =>
  ({
    ...mockEntry({ body: "my video" }),
    video: { thumbnail_url: THUMB },
    ...over
  }) as unknown as ShortsFeedEntry;
let scrollIntoView: () => void;
const open = (item: ShortsFeedEntry) => {
  const { container } = render(<WavesReelItem item={item} onReply={() => {}} />);
  return { shown: () => !!container.querySelector(`img[src="${THUMB}"]`) };
};

beforeEach(() => {
  store.nsfw = false;
  (window as any).IntersectionObserver = class {
    constructor(callback: (entries: object[]) => void) {
      scrollIntoView = () => callback([{ isIntersecting: true, intersectionRatio: 1 }]);
    }
    observe() {}
    disconnect() {}
  };
});

describe("a reel its author or the image check marked as nsfw", () => {
  it.each([{ json_metadata: { tags: ["waves", "NSFW"] } }, { nsfw: true }])(
    "neither shows its picture nor plays before the viewer asks for it: %j",
    (over) => {
      const { shown } = open(reel(over));
      expect(shown()).toBe(false);
      act(() => scrollIntoView());
      expect(screen.queryByText("player")).toBeNull();
      expect(shown()).toBe(false);

      fireEvent.click(screen.getByText("waves.nsfw-reveal"));
      expect(screen.getByText("player")).toBeTruthy();
    }
  );

  it("is like any other for a viewer who turned nsfw on", () => {
    store.nsfw = true;
    const { shown } = open(reel({ nsfw: true }));
    expect(shown()).toBe(true);
    act(() => scrollIntoView());
    expect(screen.getByText("player")).toBeTruthy();
  });

  it("does not cover others", () => {
    const { shown } = open(reel());
    expect(shown()).toBe(true);
    expect(screen.queryByText("waves.nsfw-reveal")).toBeNull();
  });
});
