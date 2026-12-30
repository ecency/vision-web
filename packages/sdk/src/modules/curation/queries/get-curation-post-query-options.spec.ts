import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, describe, expect, it } from "vitest";
import { CONFIG } from "@/modules/core";
import type { CurationPost } from "../types";
import { getCurationPostQueryOptions } from "./get-curation-post-query-options";

/** What a component that uses the options is handed for a cached answer. */
function read(post: CurationPost) {
  const client = new QueryClient();
  const options = getCurationPostQueryOptions(post.author, post.permlink);
  client.setQueryData(options.queryKey, post);
  return new QueryObserver(client, { ...options, enabled: false }).getCurrentResult().data;
}

const post = {
  author: "alice",
  permlink: "a-post",
  title: "The title",
  summary: "The summary",
  first_image: "https://example.com/a.jpg",
  recommenders: [{ username: "bob" }]
} as unknown as CurationPost;

describe("getCurationPostQueryOptions", () => {
  const { dmcaPatterns } = CONFIG;
  afterEach(() => {
    CONFIG.dmcaPatterns = dmcaPatterns;
  });

  it("hides the title, the summary and the picture of a post that was taken down", () => {
    CONFIG.dmcaPatterns = ["@alice/a-post"];

    expect(read(post)).toEqual({ ...post, title: "", summary: null, first_image: null });
  });

  it("leaves every other post as it is", () => {
    CONFIG.dmcaPatterns = ["@alice/another-post"];

    expect(read(post)).toEqual(post);
  });
});
