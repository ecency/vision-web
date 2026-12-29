import { afterEach, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useMutation: (options: unknown) => options,
}));

import { useRecordActivity, type RecordActivityOptions } from "./use-record-activity";

const fetchMock = vi.fn(async () => new Response("{}"));

const record = async (options?: RecordActivityOptions) => {
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  await (useRecordActivity("alice", "post-created", options) as any).mutationFn();
  const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
  return JSON.parse(init.body as string);
};

afterEach(() => vi.unstubAllGlobals());

it("records the page by its path", async () => {
  const { origin, pathname, host } = new URL("https://example.com/publish/new?draft=1#top");
  vi.stubGlobal("window", {
    location: { href: `${origin}${pathname}?draft=1#top`, origin, pathname, host },
  });
  expect(await record()).toMatchObject({ url: "https://example.com/publish/new", domain: "example.com" });
});

it("records the address it is given, and none outside a browser", async () => {
  expect(await record({ url: "app://editor", domain: "app" })).toMatchObject({ url: "app://editor", domain: "app" });
  vi.stubGlobal("window", undefined);
  expect(await record()).toMatchObject({ url: "", domain: "" });
});
