// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { extractArticle } from "@/server/import-article";

// The real worker file on real pages: reading a page is heavy enough to stop a
// process that also serves everyone else, so it runs beside it, with limits.
const url = "https://blog.example/posts/one";
const text = "A sentence that is long enough to count as the body of an article, with a comma. ".repeat(12);
const page = `<html><head><title>My trip</title>
  <meta property="og:image" content="https://blog.example/hero.png">
  <meta property="article:published_time" content="2026-03-04T12:00:00Z"></head>
  <body><article><h1>My trip</h1><p>${text}</p>
  <p><img data-src="/lazy.png" src="data:image/gif;base64,AAAA" width="600" height="400"></p>
  <p>${text}</p>
  <p><img src="data:image/gif;base64,AAAA"></p><noscript><img src="https://blog.example/noscript.png" onerror="x()"></noscript>
  <p>${text}</p></article></body></html>`;

/** A small page the extractor needs minutes for. */
const slowPage = `<html><body>${"<div>a, b</div>".repeat(60_000)}</body></html>`;

describe("extractArticle", () => {
  it("turns a page into markdown with its pictures and its source", async () => {
    const article = await extractArticle(page, url);
    expect(article.title).toBe("My trip");
    expect(article.thumbnail).toBe("https://blog.example/hero.png");
    expect(article.content).toContain("![](https://blog.example/hero.png)");
    expect(article.content).toContain("https://blog.example/lazy.png");
    expect(article.content).toContain("https://blog.example/noscript.png");
    expect(article.content).not.toContain("onerror");
    expect(article.content).toContain("*Originally published on [blog.example](https://blog.example/posts/one) on March 4, 2026*");
  });

  it("fails for a page without an article", async () => {
    await expect(extractArticle("<html><body></body></html>", url)).rejects.toThrow("EXTRACT_FAILED");
  });

  it("gives up on a page that takes too long, and keeps the process free meanwhile", async () => {
    let ticks = 0;
    const timer = setInterval(() => ticks++, 20);
    await expect(extractArticle(slowPage, url, { timeoutMs: 600 })).rejects.toThrow("RESPONSE_TOO_LARGE");
    clearInterval(timer);
    expect(ticks).toBeGreaterThan(10);
  });

  it("reads a few pages at a time and frees the place afterwards", async () => {
    const running = [1, 2].map(() => extractArticle(slowPage, url, { timeoutMs: 600 })).map((p) => p.catch(() => "over"));
    await expect(extractArticle(page, url)).rejects.toThrow("BUSY");
    expect(await Promise.all(running)).toEqual(["over", "over"]);
    expect((await extractArticle(page, url)).title).toBe("My trip");
  });

  it("stops at its own memory limit, whatever the server's is", async () => {
    const before = process.env.NODE_OPTIONS;
    process.env.NODE_OPTIONS = "--max-old-space-size=4096";
    try {
      await expect(extractArticle(slowPage, url, { heapMb: 64, timeoutMs: 60_000 })).rejects.toThrow("RESPONSE_TOO_LARGE");
    } finally {
      if (before === undefined) delete process.env.NODE_OPTIONS;
      else process.env.NODE_OPTIONS = before;
    }
  }, 60_000);

  it("ships the worker file in the production image", () => {
    expect(readFileSync(join(process.cwd(), "Dockerfile"), "utf8")).toContain(
      "apps/web/import-article-worker.js ./apps/web/import-article-worker.js"
    );
  });
});
