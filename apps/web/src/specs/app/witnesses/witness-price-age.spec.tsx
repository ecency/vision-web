import { act, render } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { WitnessTransformed } from "@/entities";

vi.mock("@/utils", async () => vi.importActual("@/utils"));
vi.mock("@/app/witnesses/_components/witness-vote-btn", () => ({ WitnessVoteBtn: () => null }));

import { WitnessCard } from "@/app/witnesses/_components/witness-card";

const row = {
  rank: 1,
  name: "alice",
  miss: 0,
  fee: "0.000 HIVE",
  feed: "0.250 HBD",
  version: "1.28.0",
  url: "https://ecency.com",
  priceAge: "2026-12-24T07:00:00"
} as WitnessTransformed;

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("a page that was served from a cache shows the age of a price as of now, without an error", async () => {
  const card = <WitnessCard row={row} witness="alice" />;
  vi.setSystemTime("2026-12-24T07:05:00Z");
  const host = document.createElement("div");
  host.innerHTML = renderToString(card);
  document.body.append(host);

  vi.setSystemTime("2026-12-24T07:35:00Z");
  const onRecoverableError = vi.fn();
  await act(async () => void hydrateRoot(host, card, { onRecoverableError }));
  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(host.textContent).toBe(render(card).container.textContent);
});
