import { afterEach, describe, expect, it, vi } from "vitest";
import {
  injectThreeSpeakThumbnail,
  loadThreeSpeakThumbnail
} from "@/features/post-renderer/components/utils/threeSpeakThumbnail";
import { applyThreeSpeakVideos } from "@/features/post-renderer/components/utils/threespeakVideosEnhancer";
import { ThreeSpeakVideoExtension } from "@/features/post-renderer/components/extensions/three-speak-video-extension";
import { render } from "@testing-library/react";

// The 3Speak placeholder takes its thumbnail from json_metadata.image, which
// the author writes. Like every other image in a post it loads through the
// image proxy, and metadata of the wrong shape must not break the post.

function speakLink(id = "alice/abcdefgh"): HTMLElement {
  const el = document.createElement("a");
  el.className = "markdown-video-link markdown-video-link-speak";
  el.dataset.embedSrc = `https://play.3speak.tv/watch?v=${id}&mode=iframe`;
  el.innerHTML = '<span class="markdown-video-play"></span>';
  return el;
}

describe("injectThreeSpeakThumbnail", () => {
  it("loads the thumbnail through the image proxy, not from the author's host", () => {
    const el = speakLink();
    injectThreeSpeakThumbnail(el, ["https://attacker.example/px.gif?post=1"]);
    const src = el.querySelector("img.video-thumbnail")?.getAttribute("src") ?? "";
    expect(src).toMatch(/^https:\/\/i(mages)?\.ecency\.com\//);
    expect(src).not.toContain("attacker.example");
  });

  it.each(["javascript:alert(1)", "data:image/gif;base64,AAAA", "//attacker.example/a.gif"])(
    "adds no thumbnail for %s",
    (image) => {
      const el = speakLink();
      injectThreeSpeakThumbnail(el, [image]);
      expect(el.querySelector("img.video-thumbnail")).toBeNull();
    }
  );

  it("ignores metadata that is not an array", () => {
    const el = speakLink();
    expect(() => injectThreeSpeakThumbnail(el, "https://x.example/y.jpg" as never)).not.toThrow();
    expect(el.querySelector("img.video-thumbnail")).toBeNull();
  });
});

describe("applyThreeSpeakVideos", () => {
  it("still sets up the player when json_metadata.image is a string", () => {
    const container = document.createElement("div");
    container.className = "markdown-view";
    container.appendChild(speakLink());
    document.body.appendChild(container);
    expect(() => applyThreeSpeakVideos(container, "https://x.example/y.jpg" as never)).not.toThrow();
    expect(container.querySelector(".markdown-video-link-speak .er-speak-frame")).not.toBeNull();
    container.remove();
  });
});

// #2232: a video linked as a bare player address has no thumbnail in the body and often none in json_metadata;
// 3Speak's watch API knows it. Each test uses its own video id: answers are kept per page load.
describe("loadThreeSpeakThumbnail", () => {
  const THUMB = "https://images.3speak.tv/images/1796206149452-b06469d41d5d3887.webp";

  function answering(body: unknown, ok = true) {
    const fetchMock = vi.fn(async () => ({ ok, json: async () => body }) as Response);
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  it("shows the watch API's thumbnail through the image proxy when the post has none", async () => {
    const fetchMock = answering({ success: true, thumbnail: THUMB });
    const el = speakLink("cyberspace77/7jf0r68a");
    document.body.appendChild(el);
    await loadThreeSpeakThumbnail(el, undefined);
    expect(fetchMock).toHaveBeenCalledWith("https://play.3speak.tv/api/watch?v=cyberspace77%2F7jf0r68a&info=true", expect.objectContaining({ signal: expect.anything() }));
    const img = el.querySelector("img.video-thumbnail");
    expect(img?.getAttribute("src") ?? "").toMatch(/^https:\/\/i(mages)?\.ecency\.com\//);
    // before the play button, as the metadata thumbnail is
    expect(img?.nextElementSibling?.className).toBe("markdown-video-play");
  });

  it("asks nothing when json_metadata has a thumbnail", async () => {
    const fetchMock = answering({ thumbnail: THUMB });
    const el = speakLink("alice/meta1");
    document.body.appendChild(el);
    await loadThreeSpeakThumbnail(el, ["https://images.ecency.com/p/x.png"]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(el.querySelectorAll("img.video-thumbnail")).toHaveLength(1);
  });

  it("leaves the play button alone when the request fails or the answer has no thumbnail", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    const failed = speakLink("alice/fail1");
    document.body.appendChild(failed);
    await expect(loadThreeSpeakThumbnail(failed, undefined)).resolves.toBeUndefined();
    expect(failed.querySelector("img.video-thumbnail")).toBeNull();

    answering({ thumbnail: "javascript:alert(1)" });
    const empty = speakLink("alice/empty1");
    document.body.appendChild(empty);
    await loadThreeSpeakThumbnail(empty, undefined);
    expect(empty.querySelector("img.video-thumbnail")).toBeNull();

    answering({ thumbnail: THUMB }, false);
    const refused = speakLink("alice/refused1");
    document.body.appendChild(refused);
    await loadThreeSpeakThumbnail(refused, undefined);
    expect(refused.querySelector("img.video-thumbnail")).toBeNull();
  });

  it("adds nothing to a link that left the page before the answer", async () => {
    answering({ thumbnail: THUMB });
    const el = speakLink("alice/gone1");
    document.body.appendChild(el);
    const pending = loadThreeSpeakThumbnail(el, undefined);
    el.remove();
    await pending;
    expect(el.querySelector("img.video-thumbnail")).toBeNull();
  });

  it("asks once for a video shown twice", async () => {
    const fetchMock = answering({ thumbnail: THUMB });
    const a = speakLink("alice/twice1");
    const b = speakLink("alice/twice1");
    document.body.append(a, b);
    await Promise.all([loadThreeSpeakThumbnail(a, undefined), loadThreeSpeakThumbnail(b, undefined)]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a.querySelector("img.video-thumbnail")).not.toBeNull();
    expect(b.querySelector("img.video-thumbnail")).not.toBeNull();
  });

  it("keeps a late thumbnail hidden while the player is open", async () => {
    answering({ thumbnail: THUMB });
    const el = speakLink("alice/late1");
    document.body.appendChild(el);
    // the reader pressed play before the answer came: the placeholder is hidden
    (el.querySelector(".markdown-video-play") as HTMLElement).style.display = "none";
    await loadThreeSpeakThumbnail(el, undefined);
    expect((el.querySelector("img.video-thumbnail") as HTMLElement | null)?.style.display).toBe("none");
  });
});

// Review (#2232): the two places that set up a 3Speak link use the lookup, and a failed answer is asked again later.
describe("3Speak links without a thumbnail, as the post renders them", () => {
  const THUMB = "https://images.3speak.tv/images/1-ab.webp";

  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  function inView(id: string) {
    const view = document.createElement("div");
    view.className = "markdown-view";
    view.appendChild(speakLink(id));
    document.body.appendChild(view);
    return view;
  }

  it("applyThreeSpeakVideos shows the watch API's thumbnail", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ thumbnail: THUMB }) }) as Response));
    const view = inView("alice/apply1");
    applyThreeSpeakVideos(view, undefined);
    await vi.waitFor(() => expect(view.querySelector("img.video-thumbnail")).not.toBeNull());
  });

  it("ThreeSpeakVideoExtension shows the watch API's thumbnail", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ thumbnail: THUMB }) }) as Response));
    const view = inView("alice/ext1");
    const host = document.createElement("div");
    host.appendChild(view);
    document.body.appendChild(host);
    const ref = { current: host };
    render(<ThreeSpeakVideoExtension containerRef={ref} images={undefined} html="x" />);
    await vi.waitFor(() => expect(view.querySelector("img.video-thumbnail")).not.toBeNull());
  });

  it("asks again after a failed answer", async () => {
    const failing = vi.fn(async () => ({ ok: false, json: async () => ({}) }) as Response);
    vi.stubGlobal("fetch", failing);
    const first = speakLink("alice/retry1");
    document.body.appendChild(first);
    await loadThreeSpeakThumbnail(first, undefined);
    expect(first.querySelector("img.video-thumbnail")).toBeNull();

    const answering = vi.fn(async () => ({ ok: true, json: async () => ({ thumbnail: THUMB }) }) as Response);
    vi.stubGlobal("fetch", answering);
    const again = speakLink("alice/retry1");
    document.body.appendChild(again);
    await loadThreeSpeakThumbnail(again, undefined);
    expect(answering).toHaveBeenCalledTimes(1);
    expect(again.querySelector("img.video-thumbnail")).not.toBeNull();
  });

  it("keeps a late thumbnail hidden behind an open player that has no play button", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ thumbnail: THUMB }) }) as Response));
    const el = speakLink("alice/open1");
    el.innerHTML = '<div class="er-speak-frame"><iframe class="speak-iframe"></iframe></div>';
    document.body.appendChild(el);
    await loadThreeSpeakThumbnail(el, undefined);
    expect((el.querySelector("img.video-thumbnail") as HTMLElement | null)?.style.display).toBe("none");
  });
});

// Review (#2233): browsers without AbortSignal.timeout still get the thumbnail; metadata that arrives later wins.
describe("3Speak thumbnails, review round", () => {
  const THUMB = "https://images.3speak.tv/images/1-ab.webp";

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("still asks 3Speak where AbortSignal.timeout is missing (older Safari)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ thumbnail: THUMB }) }) as Response));
    const original = AbortSignal.timeout;
    // @ts-expect-error older browsers have no AbortSignal.timeout
    delete AbortSignal.timeout;
    try {
      const el = speakLink("alice/safari1");
      document.body.appendChild(el);
      await expect(loadThreeSpeakThumbnail(el, undefined)).resolves.toBeUndefined();
      expect(el.querySelector("img.video-thumbnail")).not.toBeNull();
    } finally {
      AbortSignal.timeout = original;
    }
  });

  it("lets a metadata image that comes later replace the API thumbnail, and keeps a body thumbnail", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ thumbnail: THUMB }) }) as Response));
    const el = speakLink("alice/later1");
    document.body.appendChild(el);
    await loadThreeSpeakThumbnail(el, undefined);
    const apiSrc = el.querySelector("img.video-thumbnail")?.getAttribute("src");
    expect(apiSrc).toBeTruthy();
    await loadThreeSpeakThumbnail(el, ["https://images.ecency.com/p/later1.png"]);
    const imgs = el.querySelectorAll("img.video-thumbnail");
    expect(imgs).toHaveLength(1);
    expect(imgs[0].getAttribute("src")).not.toBe(apiSrc);

    // a thumbnail render-helper put in from the body stays
    const body = speakLink("alice/body1");
    body.insertAdjacentHTML("afterbegin", '<img class="no-replace video-thumbnail" src="https://images.ecency.com/p/body.png">');
    document.body.appendChild(body);
    await loadThreeSpeakThumbnail(body, ["https://images.ecency.com/p/other.png"]);
    expect(body.querySelectorAll("img.video-thumbnail")).toHaveLength(1);
    expect(body.querySelector("img.video-thumbnail")?.getAttribute("src")).toBe("https://images.ecency.com/p/body.png");
  });
});
