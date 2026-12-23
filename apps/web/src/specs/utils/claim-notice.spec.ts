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

beforeEach(() => {
  vi.useFakeTimers();
  held.clear();
  hidden = false;
  vi.stubGlobal("navigator", { locks: { request } });
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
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
  await vi.advanceTimersByTimeAsync(400);
  expect([await behind, await inFront]).toEqual([false, true]);
});

it("shows the notice where tabs cannot agree", async () => {
  vi.stubGlobal("navigator", {});
  expect(await claimNotice("a")).toBe(true);
  vi.stubGlobal("navigator", { locks: { request: () => Promise.reject(new Error("no")) } });
  expect(await claimNotice("a")).toBe(true);
});
