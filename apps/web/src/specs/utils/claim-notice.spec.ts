import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { claimNotice } from "@/utils/claim-notice";

const held = new Set<string>();
const request = async (
  name: string,
  _options: unknown,
  run: (lock: object | null) => Promise<unknown> | undefined
) => {
  if (held.has(name)) return run(null);
  held.add(name);
  await run({ name });
  held.delete(name);
};
let hidden = false;
let focused = true;

beforeEach(() => {
  vi.useFakeTimers();
  held.clear();
  hidden = false;
  focused = true;
  vi.stubGlobal("navigator", { locks: { request } });
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("gives a notice to one tab, and the next one again", async () => {
  expect(await Promise.all([claimNotice("a"), claimNotice("a"), claimNotice("b")])).toEqual([
    true,
    false,
    true
  ]);
  await vi.advanceTimersByTimeAsync(11_000);
  expect(await claimNotice("a")).toBe(true);
});

it("prefers the tab somebody looks at", async () => {
  hidden = true;
  const behind = claimNotice("a");
  hidden = false;
  const inFront = claimNotice("a");
  await vi.advanceTimersByTimeAsync(1000);
  expect([await behind, await inFront]).toEqual([false, true]);
});

it("of two windows side by side the one in use, and either of them before a hidden tab", async () => {
  focused = false;
  const beside = claimNotice("a");
  const besideOnly = claimNotice("b");
  hidden = true;
  const behind = claimNotice("b");
  hidden = false;
  focused = true;
  const inUse = claimNotice("a");
  await vi.advanceTimersByTimeAsync(1000);
  expect([await beside, await inUse]).toEqual([false, true]);
  expect([await besideOnly, await behind]).toEqual([true, false]);
});

it("shows the notice where tabs cannot agree", async () => {
  vi.stubGlobal("navigator", {});
  expect(await claimNotice("a")).toBe(true);
  vi.stubGlobal("navigator", { locks: { request: () => Promise.reject(new Error("no")) } });
  expect(await claimNotice("a")).toBe(true);
});
