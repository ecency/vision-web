import React, { useLayoutEffect } from "react";
import "@testing-library/jest-dom";
import { act, render, screen } from "@testing-library/react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

// The tabs are in the page the server sends, and what is pinned is known only to the browser.

const h = vi.hoisted(() => ({ activeUser: { username: "alice" } }));
vi.mock("@/app/waves/_components", async () => ({
  WavesFeedTabs: (await vi.importActual<{ WavesFeedTabs: unknown }>("@/app/waves/_components/waves-feed-tabs"))
    .WavesFeedTabs,
  WavesCreateCard: () => null,
  WavesCustomFeedsDialog: () => null,
  WavesListView: () => null,
  WavesReelsView: () => null
}));
vi.mock("@/features/waves/components/waves-onboarding-checklist", () => ({ WavesOnboardingChecklist: () => null }));
vi.mock("@/app/waves/_context", () => ({
  useWavesTagFilter: () => ({ selectedTag: null, selectedSource: null, setSelectedTag: vi.fn(), setSelectedSource: vi.fn() })
}));
vi.mock("@/core/hooks/use-active-account", () => ({ useActiveAccount: () => ({ activeUser: h.activeUser }) }));

import { WavesPage } from "@/app/waves/_page";

let root: Root | undefined;
const onRecoverableError = vi.fn();

async function open(stored: Record<string, unknown>) {
  const host = document.createElement("div");
  vi.stubGlobal("window", undefined);
  try {
    host.innerHTML = renderToString(<WavesPage />);
  } finally {
    vi.unstubAllGlobals();
  }
  document.body.append(host);
  Object.entries(stored).forEach(([key, value]) => localStorage.setItem(`ecency_waves_${key}`, JSON.stringify(value)));
  await act(async () => void (root = hydrateRoot(host, <WavesPage />, { onRecoverableError })));
}

beforeEach(() => {
  localStorage.clear();
  onRecoverableError.mockClear();
});
afterEach(async () => {
  await act(async () => root?.unmount());
  document.body.innerHTML = "";
  localStorage.clear();
});

it("shows the pinned tabs without throwing the served page away", async () => {
  await open({ custom_tags: ["photography"], custom_sources: ["peak.snaps"] });
  expect(screen.getByRole("button", { name: /photography/ })).toBeInTheDocument();
  expect(onRecoverableError).not.toHaveBeenCalled();
});

it("shows them at once when the page is opened from inside the site", () => {
  localStorage.setItem("ecency_waves_custom_tags", JSON.stringify(["photography"]));
  localStorage.setItem("ecency_waves_feed_type", JSON.stringify("following"));
  // What is there before any effect has run.
  const seen: string[] = [];
  const Page = () => {
    useLayoutEffect(() => {
      seen.push(...screen.getAllByRole("button").map((tab) => `${tab.textContent} ${tab.ariaPressed ?? tab.getAttribute("aria-pressed")}`));
    }, []);
    return <WavesPage />;
  };
  render(<Page />);
  expect(seen).toContain("waves.feed.following true");
  expect(seen.join()).toContain("photography");
});

it("marks the feed that was open the last time", async () => {
  await open({ feed_type: "following" });
  const pressed = screen.getAllByRole("button", { pressed: true }).map((tab) => tab.textContent);
  expect(pressed).toEqual(["waves.feed.following"]);
});
