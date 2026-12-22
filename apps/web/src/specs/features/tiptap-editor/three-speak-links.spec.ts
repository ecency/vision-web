import { describe, expect, it } from "vitest";
import { simpleMarkdownToHTML } from "@ecency/render-helper";
import { parseAllExtensionsToDoc } from "@/features/tiptap-editor/functions/parse-all-extensions-to-doc";
import { threeSpeakPlayerUrl } from "@/features/tiptap-editor/functions/three-speak-player-url";

const parse = (markdown: string) => parseAllExtensionsToDoc(simpleMarkdownToHTML(markdown));

describe("3Speak links in the editor", () => {
  it.each([
    "https://3speak.tv/watch?v=alice/abcd1234",
    "https://play.3speak.tv/embed?v=alice/abcd1234",
    "https://play.3speak.tv/watch?v=alice/abcd1234&mode=iframe",
    "https://play.3speak.tv/watch?v=alice/abcd1234/",
    "https://play.3speak.tv/embed/alice/abcd1234"
  ])("turns %s into the video", (url) => {
    expect(parse(url)).toContain("data-three-speak-video");
    expect(parse(`[![](https://images.ecency.com/a.png)](${url})`)).toContain("data-three-speak-video");
    expect(threeSpeakPlayerUrl(url)).toBe("https://play.3speak.tv/watch?v=alice/abcd1234&mode=iframe");
  });

  it.each([
    "https://other.example/?3speak.tv",
    "https://3speak.tv.other.example/watch?v=alice/abcd1234",
    "https://3speak.tv@other.example/watch?v=alice/abcd1234",
    "https://3speak.tv/user/alice",
    "https://blog.example/3speak.tv/post",
    "http://3speak.tv/watch",
    "javascript:3speak.tv"
  ])("never frames %s", (url) => {
    const html = parse(`[my link](${url})`);
    expect(html).not.toContain("data-three-speak-video");
    expect(html).toContain("my link");
    expect(threeSpeakPlayerUrl(url)).toBeNull();
  });

  it("turns an address typed without https into the video", () => {
    expect(parse("www.3speak.tv/watch?v=alice/abcd1234")).toContain("data-three-speak-video");
  });

  it("keeps a video link that has its own wording as a link", () => {
    const html = parse("[watch my trip](https://3speak.tv/watch?v=alice/abcd1234)");
    expect(html).not.toContain("data-three-speak-video");
    expect(html).toContain("watch my trip");
  });
});
