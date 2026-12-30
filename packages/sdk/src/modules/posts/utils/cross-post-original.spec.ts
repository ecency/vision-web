import { describe, expect, it } from "vitest";
import type { Entry } from "../types";
import { getCrossPostOriginal } from "./cross-post-original";

const crossPost = (json_metadata: unknown, rest: Partial<Entry> = {}) =>
  ({ author: "alice", permlink: "xp", json_metadata, ...rest }) as Entry;

const ORIGINAL = { original_author: "bob", original_permlink: "orig" };

describe("getCrossPostOriginal", () => {
  it("names the post a cross-post points at", () => {
    expect(getCrossPostOriginal(crossPost({ tags: ["cross-post"], ...ORIGINAL }))).toEqual({
      author: "bob",
      permlink: "orig"
    });
  });

  it("reads the names as a node does, without spaces around them", () => {
    expect(
      getCrossPostOriginal(
        crossPost({ tags: ["cross-post"], original_author: " bob", original_permlink: "orig " })
      )
    ).toEqual({ author: "bob", permlink: "orig" });
  });

  it.each([
    ["a post without the tag", { tags: ["photography"], ...ORIGINAL }],
    ["a post with the tag further down", { tags: ["photography", "cross-post"], ...ORIGINAL }],
    ["tags that are one text", { tags: "cross-post", ...ORIGINAL }],
    ["no original", { tags: ["cross-post"] }],
    ["an original that is not text", { tags: ["cross-post"], original_author: { a: 1 }, original_permlink: ["orig"] }],
    ["an empty original", { tags: ["cross-post"], original_author: "", original_permlink: "orig" }],
    ["a blank original", { tags: ["cross-post"], original_author: "bob", original_permlink: " " }],
    ["itself", { tags: ["cross-post"], original_author: "alice", original_permlink: "xp" }],
    ["itself with a space", { tags: ["cross-post"], original_author: "alice", original_permlink: "xp " }],
    ["no metadata", null],
    ["metadata that is text", "cross-post"]
  ])("is null for %s", (_, meta) => {
    expect(getCrossPostOriginal(crossPost(meta))).toBeNull();
  });

  it("is null for a reply: only a post can be a cross-post", () => {
    const meta = { tags: ["cross-post"], ...ORIGINAL };
    expect(getCrossPostOriginal(crossPost(meta, { parent_author: "carol", depth: 1 }))).toBeNull();
  });

  it("is null without a post", () => {
    expect(getCrossPostOriginal(undefined)).toBeNull();
    expect(getCrossPostOriginal(null)).toBeNull();
  });
});
