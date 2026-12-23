import { act, render } from "@testing-library/react";
import React, { useEffect, useRef } from "react";
import { describe, expect, it } from "vitest";
import { TwitterExtension } from "@/features/post-renderer/components/extensions/twitter-extension";
import { applyTwitterEmbeds } from "@/features/post-renderer/components/utils/twitterEnhancer";

const Tweet = ({ id }: { id: string }) => <i>{id}</i>;

/** The body as the web page renders it, or as the plain renderer (previews) does. */
function Body({ href, via }: { href: string; via: "extension" | "enhancer" }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (via === "enhancer") applyTwitterEmbeds(ref.current!, Tweet);
  }, [via]);
  return (
    <div ref={ref}>
      <div className="markdown-view">
        <a className="markdown-external-link" href={href}>
          the link
        </a>
      </div>
      {via === "extension" && <TwitterExtension containerRef={ref} ComponentInstance={Tweet} />}
    </div>
  );
}

const show = async (href: string, via: "extension" | "enhancer") => {
  const { container } = render(<Body href={href} via={via} />);
  await act(async () => {});
  return container.querySelector("i")?.textContent ?? container.textContent;
};

describe.each(["extension", "enhancer"] as const)("links to X and Twitter (%s)", (via) => {
  it.each([
    ["https://x.com/alice/status/123", "123"],
    ["https://www.twitter.com/alice/status/123/", "123"],
    ["https://twitter.com/alice/status/123/photo/1", "123"],
    ["https://x.com/i/web/status/123?s=20", "123"]
  ])("shows the tweet: %s", async (href, id) => {
    expect(await show(href, via)).toBe(id);
  });

  it.each([
    "https://x.com/alice",
    "https://x.com/hashtag/hive",
    "https://x.com/alice/status/",
    "https://x.com/alice/lists/123",
    "https://x.com.example.org/alice/status/123",
    "http://x.com/alice/status/123"
  ])("stays a link: %s", async (href) => {
    expect(await show(href, via)).toBe("the link");
  });
});
