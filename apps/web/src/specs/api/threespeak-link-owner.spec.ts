import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ linkVideoToHive: vi.fn(async () => undefined) }));
vi.mock("@/api/threespeak-embed/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/threespeak-embed/api")>()),
  linkVideoToHive: api.linkVideoToHive
}));

import { linkThreeSpeakEmbed } from "@/api/threespeak-embed/link-after-broadcast";

const publish = (body: string) => linkThreeSpeakEmbed(body, { hiveAuthor: "alice", hivePermlink: "my-post" });

describe("linking a 3Speak video to a new post", () => {
  beforeEach(() => api.linkVideoToHive.mockClear());

  it("links the author's own video", () => {
    publish("https://play.3speak.tv/embed?v=alice/abcd1234");
    expect(api.linkVideoToHive).toHaveBeenCalledWith(expect.objectContaining({ videoPermlink: "abcd1234" }));
  });

  it("leaves someone else's video alone", () => {
    publish("https://play.3speak.tv/embed?v=bob/abcd1234");
    expect(api.linkVideoToHive).not.toHaveBeenCalled();
  });

  it("never links a part of a reference", () => {
    publish("https://play.3speak.tv/embed?v=alice/abcd1234%2Dother");
    expect(api.linkVideoToHive).not.toHaveBeenCalled();
  });

  it("links the author's own video embedded after someone else's", () => {
    publish("https://play.3speak.tv/embed?v=bob/abcd1234\n\nhttps://play.3speak.tv/embed?v=alice/efgh5678&mode=iframe");
    expect(api.linkVideoToHive).toHaveBeenCalledTimes(1);
    expect(api.linkVideoToHive).toHaveBeenCalledWith(expect.objectContaining({ videoPermlink: "efgh5678" }));
  });

  // What the rich editor writes for a video.
  it("links a video shown as a linked thumbnail", () => {
    publish('[<img src="https://images.ecency.com/t.png" alt="" />](https://play.3speak.tv/embed?v=alice/abcd1234)');
    expect(api.linkVideoToHive).toHaveBeenCalledWith(expect.objectContaining({ videoPermlink: "abcd1234" }));
  });
});
