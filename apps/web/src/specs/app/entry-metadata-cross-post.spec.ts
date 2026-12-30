// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { prefetchQuery } = vi.hoisted(() => ({ prefetchQuery: vi.fn() }));

vi.mock("@/core/react-query", () => ({ prefetchQuery }));
vi.mock("@ecency/sdk", async () => ({
  ...(await vi.importActual<Record<string, unknown>>(
    "../../../../../packages/sdk/src/modules/posts/utils/cross-post-original"
  )),
  getProfilesQueryOptions: (names: string[]) => ({ queryKey: ["profiles", ...names] })
}));
vi.mock("@/core/caches", () => ({
  EcencyEntriesCacheManagement: {
    getEntryQueryByPath: (author: string, permlink: string) => ({
      queryKey: ["bridge", author, permlink]
    })
  }
}));
vi.mock("@/utils/server-app-base", () => ({ getServerAppBase: async () => "https://ecency.com" }));
vi.mock("@/utils", async () => ({
  ...(await vi.importActual<object>("@/utils/parse-date")),
  ...(await vi.importActual<object>("@/utils/safe-decode-uri")),
  ...(await vi.importActual<object>("@/utils/truncate"))
}));

import { generateEntryMetadata } from "@/app/(dynamicPages)/entry/_helpers/generate-entry-metadata";

const post = (rest: object) => ({
  body: "A body comfortably past the thin-content floor. ".repeat(6),
  category: "hive-125125",
  created: "2026-01-01T00:00:00",
  updated: "2026-01-01T00:00:00",
  author_reputation: 70,
  children: 0,
  depth: 0,
  stats: { flag_weight: 0, gray: false, hide: false, total_votes: 3 },
  ...rest
});
const ORIGINAL = post({
  author: "alice",
  permlink: "orig",
  title: "Mountains",
  json_metadata: { tags: ["photography"], canonical_url: "https://blog.example/mountains" }
});
const CROSS_POST = post({
  author: "bob",
  permlink: "xp",
  title: "Mountains (shared)",
  body: "This is a cross post of [@alice/orig](/@alice/orig) by @bob.<br><br>Look at this",
  created: "2026-02-02T00:00:00",
  json_metadata: { tags: ["cross-post"], original_author: "alice", original_permlink: "orig" }
});

let chain: Record<string, unknown>;
let reputation: number;

beforeEach(() => {
  chain = { "alice/orig": ORIGINAL, "bob/xp": CROSS_POST };
  reputation = 70;
  prefetchQuery.mockImplementation(async ({ queryKey: [kind, author, permlink] }) =>
    kind === "bridge" ? chain[`${author}/${permlink}`] : [{ name: author, reputation, post_count: 120 }]
  );
});

describe("the head of a cross-post's page", () => {
  it("is the one of the original, which it names as the main version", async () => {
    const meta = await generateEntryMetadata("bob", "xp");
    expect(meta).toEqual(await generateEntryMetadata("alice", "orig"));
    expect(meta.title).toBe("Mountains");
    expect(meta.alternates?.canonical).toBe("https://ecency.com/@alice/orig");
    expect(meta.openGraph?.url).toBe("https://ecency.com/@alice/orig");
    expect(meta.robots).toBeUndefined();
  });

  it("does not wait for the original as long as for the post itself", async () => {
    await generateEntryMetadata("bob", "xp");
    const [, options] = prefetchQuery.mock.calls.find(([{ queryKey }]) => queryKey[1] === "alice")!;
    expect(options.timeoutMs).toBeLessThanOrEqual(5_000);
  });

  it.each([
    ["the cross-poster has a low reputation", () => (reputation = 20)],
    ["the original's author has one", () => (chain["alice/orig"] = { ...ORIGINAL, author_reputation: 20 })],
    [
      "the original is adult content",
      () => (chain["alice/orig"] = { ...ORIGINAL, json_metadata: { tags: ["photography", "nsfw"] } })
    ]
  ])("keeps it out of search engines when %s", async (_, change) => {
    change();
    const meta = await generateEntryMetadata("bob", "xp");
    expect(meta.robots).toBe("noindex, nofollow");
    expect(meta.alternates?.types).toBeUndefined();
  });

  it("is its own when the original can not be read", async () => {
    delete chain["alice/orig"];
    const meta = await generateEntryMetadata("bob", "xp");
    expect(meta.title).toBe("Mountains (shared)");
    expect(meta.alternates?.canonical).toBe("https://ecency.com/@bob/xp");
  });
});
