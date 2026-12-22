"use strict";

/**
 * Turns one fetched page into an article, for POST /api/import. Runs as a
 * process of its own (see src/server/import-article.ts): parsing a page somebody
 * else wrote can take any amount of time and memory, and here both are limited
 * without holding up the process that serves everyone else.
 *
 * Plain CommonJS next to the app because a process starts from a file, and the
 * bundled server has none for it. The Dockerfile copies it into the image.
 */
const { JSDOM } = require("jsdom");
const { Readability } = require("@mozilla/readability");
const Turndown = require("turndown");

/**
 * Pre-process HTML before Readability to fix lazy-loaded images.
 * Many sites (Medium, Substack, etc.) use data-src, srcset, or
 * <noscript> wrappers instead of plain <img src>.
 */

// Attributes copied from a noscript-recovered <img>. Everything else
// (including on*, style, srcdoc, etc.) is dropped during migration.
const NOSCRIPT_IMG_ALLOWED_ATTRS = [
  "src", "alt", "title", "width", "height",
  "data-src", "data-original", "data-lazy-src", "srcset"
];

/**
 * Resolve a candidate image src against the document base, then require
 * the absolute form be http(s). Returns the normalized URL or null when
 * the input would resolve to javascript:/data:/file:/etc. or fails to
 * parse. Accepts absolute, protocol-relative, root-relative and
 * document-relative inputs — sites Medium/Substack/etc. lazy-load with
 * any of those forms.
 */
function normalizeImgSrc(candidate, baseURI) {
  if (!candidate) return null;
  try {
    const absolute = new URL(candidate.trim(), baseURI).toString();
    return /^https?:\/\//i.test(absolute) ? absolute : null;
  } catch {
    return null;
  }
}

function fixLazyImages(document) {
  const baseURI = document.baseURI;
  // DOMParser sourced from the JSDOM window so we can parse untrusted
  // noscript fragments without ever touching innerHTML.
  const view = document.defaultView;
  const ParserCtor = view?.DOMParser;

  // 1. Unwrap <noscript> images — many sites hide the real <img> inside <noscript>.
  // Parse via DOMParser (no script execution) and migrate only the
  // <img> elements with a whitelisted attribute set. This avoids the
  // innerHTML sink entirely; any script/style/iframe/on*-handlers in
  // the noscript payload are dropped because we don't copy them.
  if (ParserCtor) {
    for (const noscript of Array.from(document.querySelectorAll("noscript"))) {
      const content = noscript.textContent || "";
      if (!/<img\s/i.test(content)) continue;

      const parsed = new ParserCtor().parseFromString(
        `<!DOCTYPE html><body>${content}</body>`,
        "text/html"
      );
      const sourceImgs = Array.from(parsed.querySelectorAll("img"));
      if (sourceImgs.length === 0) continue;

      const wrapper = document.createElement("div");
      for (const sourceImg of sourceImgs) {
        const safe = document.createElement("img");
        for (const attr of NOSCRIPT_IMG_ALLOWED_ATTRS) {
          const v = sourceImg.getAttribute(attr);
          if (v != null) safe.setAttribute(attr, v);
        }
        wrapper.appendChild(safe);
      }
      noscript.parentNode?.replaceChild(wrapper, noscript);
    }
  }

  // 2. Resolve data-src, data-original, data-lazy-src → src
  for (const img of Array.from(document.querySelectorAll("img"))) {
    const currentSrc = img.getAttribute("src");
    const needsSrc = !currentSrc || currentSrc.startsWith("data:");

    const lazySrc =
      img.getAttribute("data-src") ||
      img.getAttribute("data-original") ||
      img.getAttribute("data-lazy-src");

    const normalizedLazy = normalizeImgSrc(lazySrc, baseURI);
    if (normalizedLazy && needsSrc) {
      img.setAttribute("src", normalizedLazy);
    }

    // 3. Pick highest-res from srcset if src is missing or a placeholder
    const srcset = img.getAttribute("srcset");
    const stillNeedsSrc = !img.getAttribute("src") || img.getAttribute("src")?.startsWith("data:");
    if (srcset && stillNeedsSrc) {
      const best = srcset
        .split(",")
        .map((s) => s.trim().split(/\s+/))
        .sort((a, b) => {
          const widthA = parseInt(a[1] || "0");
          const widthB = parseInt(b[1] || "0");
          return widthB - widthA;
        })[0];
      const normalizedBest = normalizeImgSrc(best?.[0], baseURI);
      if (normalizedBest) {
        img.setAttribute("src", normalizedBest);
      }
    }

    // 4. Remove tiny tracking pixels / spacer gifs
    const src = img.getAttribute("src") || "";
    const width = parseInt(img.getAttribute("width") || "0");
    const height = parseInt(img.getAttribute("height") || "0");
    if ((width > 0 && width < 3) || (height > 0 && height < 3) || src.includes("stat.") || src.includes("/pixel")) {
      img.remove();
    }
  }
}

function extract(html, url) {
  const dom = new JSDOM(html, { url });
  const document = dom.window.document;

  // Extract metadata before Readability modifies the DOM
  const ogImage =
    document
      .querySelector('meta[property="og:image"]')
      ?.getAttribute("content") || "";

  // Extract publish date from common meta tags
  const publishDate =
    document.querySelector('meta[property="article:published_time"]')?.getAttribute("content") ||
    document.querySelector('meta[name="date"]')?.getAttribute("content") ||
    document.querySelector('meta[name="publish_date"]')?.getAttribute("content") ||
    document.querySelector('meta[property="og:article:published_time"]')?.getAttribute("content") ||
    document.querySelector("time[datetime]")?.getAttribute("datetime") ||
    "";

  // Fix lazy-loaded images before extraction
  fixLazyImages(document);

  const reader = new Readability(document);
  const article = reader.parse();

  if (!article) {
    throw new Error("EXTRACT_FAILED");
  }

  // Convert extracted HTML to markdown for editor compatibility
  const turndown = new Turndown({
    headingStyle: "atx",
    codeBlockStyle: "fenced"
  });
  let markdown = turndown.turndown(article.content || "");

  // Prepend og:image as hero image if the body doesn't already contain it
  if (ogImage && !markdown.includes(ogImage)) {
    markdown = `![](${ogImage})\n\n${markdown}`;
  }

  // Append source attribution with publish date
  const hostname = new URL(url).hostname.replace("www.", "");
  let datePart = "";
  if (publishDate) {
    const parsed = new Date(publishDate);
    if (!isNaN(parsed.getTime())) {
      datePart = ` on ${parsed.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })}`;
    }
  }
  markdown += `\n\n---\n*Originally published on [${hostname}](${url})${datePart}*\n`;

  return {
    title: article.title || "",
    content: markdown,
    thumbnail: ogImage
  };
}

process.once("message", ({ html, url }) => {
  let result;
  try {
    result = { article: extract(html, url) };
  } catch (error) {
    result = { error: error instanceof Error ? error.message : String(error) };
  }
  process.send(result);
});
