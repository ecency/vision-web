import { linkify } from './chunk-T3KGUWR5.js';
import { replaceInLongList } from './chunk-NTQFOSSQ.js';
import { markInternalThumbnail } from './chunk-NQZM6AV2.js';
import { WHITE_LIST } from './chunk-UKFBJKIZ.js';
import { YOUTUBE_REGEX, POST_REGEX } from './chunk-KB72Q476.js';
import { proxifyImageSrc } from './chunk-OVMLYJEC.js';
import { regexMatches } from './chunk-SH6RGNOF.js';
import { DOMParser } from './chunk-HOTV3G27.js';
import { sanitizePermlink, isValidUsername, isValidPermlink, youtubeVideoLinkClass, extractYtStartTime } from './chunk-GW4ON6ZY.js';

// src/methods/text.method.ts
function hasAncestor(node, tagNames) {
  let current = node.parentNode;
  while (current) {
    if (tagNames.includes(current.nodeName.toLowerCase())) {
      return true;
    }
    current = current.parentNode;
  }
  return false;
}
var CHIP_CLASSES = ["er-author-link", "er-tag-link"];
function hasChipAncestor(node) {
  let current = node.parentNode;
  while (current) {
    const el = current;
    const className = typeof el.getAttribute === "function" ? el.getAttribute("class") : null;
    if (className && className.split(/\s+/).some((token) => CHIP_CLASSES.includes(token))) {
      return true;
    }
    current = current.parentNode;
  }
  return false;
}
var ADDRESS_START = /(?:https?:\/\/)?[\w.-]{0,60}$/i;
var ADDRESS_REST = /^(?:[?&#/][\w\-.~:/?#@$&*+=%]*)?/;
function videoCard(doc, match, address, isFurther) {
  const vid = match[1];
  const container = doc.createElement("p");
  const anchor = doc.createElement("a");
  anchor.setAttribute("class", youtubeVideoLinkClass(match[0]));
  anchor.setAttribute("data-embed-src", `https://www.youtube.com/embed/${vid}?autoplay=1`);
  anchor.setAttribute("data-youtube", vid);
  const startTime = extractYtStartTime(address);
  if (startTime) anchor.setAttribute("data-start-time", startTime);
  const thumbImg = doc.createElement("img");
  thumbImg.setAttribute("class", "no-replace video-thumbnail");
  markInternalThumbnail(thumbImg);
  if (isFurther) thumbImg.setAttribute("loading", "lazy");
  thumbImg.setAttribute("src", proxifyImageSrc(`https://img.youtube.com/vi/${vid.split("?")[0]}/hqdefault.jpg`, 0, 0, "match"));
  anchor.appendChild(thumbImg);
  const play = doc.createElement("span");
  play.setAttribute("class", "markdown-video-play");
  anchor.appendChild(play);
  container.appendChild(anchor);
  return container;
}
function text(node, forApp, renderOptions) {
  if (!node || !node.parentNode) {
    return;
  }
  if (hasAncestor(node, ["a", "code", "pre"])) {
    return;
  }
  if (renderOptions?.inertAuthorAndTagChips && hasChipAncestor(node)) {
    return;
  }
  const nodeValue = node.nodeValue || "";
  const escaped = nodeValue.replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const linkified = linkify(escaped, forApp, renderOptions);
  if (linkified !== escaped) {
    const doc2 = DOMParser.parseFromString(
      `<span class="wr">${linkified}</span>`,
      "text/html"
    );
    const replaceNode = doc2.body?.firstChild || doc2.firstChild;
    if (replaceNode) {
      replaceInLongList(node, replaceNode);
    }
    return;
  }
  const doc = node.ownerDocument;
  const parts = doc.createDocumentFragment();
  let end = 0;
  for (const word of regexMatches(nodeValue, /(?:https?:\/\/)?(?:(?!https?:\/\/)\S)+/gi)) {
    const match = YOUTUBE_REGEX.exec(word[0]);
    if (!match) continue;
    const start = match.index - ADDRESS_START.exec(word[0].slice(Math.max(0, match.index - 70), match.index))[0].length;
    const rest = ADDRESS_REST.exec(word[0].slice(match.index + match[0].length))[0].replace(/[.:?*~]{1,9}$/, "");
    const address = word[0].slice(start, match.index + match[0].length) + rest;
    const before = nodeValue.slice(end, word.index + start);
    if (before) parts.appendChild(doc.createTextNode(before));
    parts.appendChild(videoCard(doc, match, address, end > 0));
    end = word.index + start + address.length;
  }
  if (end > 0) {
    const after = nodeValue.slice(end);
    if (after) parts.appendChild(doc.createTextNode(after));
    replaceInLongList(node, parts);
    return;
  }
  if (nodeValue && typeof nodeValue === "string") {
    const postMatch = nodeValue.trim().match(POST_REGEX);
    if (postMatch && WHITE_LIST.includes(postMatch[1].replace(/^www\./, ""))) {
      const tag = postMatch[2];
      const author = postMatch[3].replace("@", "");
      const permlink = sanitizePermlink(postMatch[4]);
      if (!tag || !/^[a-z0-9_-]+$/i.test(tag)) return;
      if (!isValidUsername(author)) return;
      if (!isValidPermlink(permlink)) return;
      const attrs = forApp ? `data-tag="${tag}" data-author="${author}" data-permlink="${permlink}" class="markdown-post-link"` : `class="markdown-post-link" href="/@${author}/${permlink}"`;
      const doc2 = DOMParser.parseFromString(
        `<a ${attrs}>/@${author}/${permlink}</a>`,
        "text/html"
      );
      const replaceNode = doc2.body?.firstChild || doc2.firstChild;
      if (replaceNode) {
        node.parentNode.replaceChild(replaceNode, node);
      }
    }
  }
}

export { text };
//# sourceMappingURL=chunk-P6RJ43TC.js.map
//# sourceMappingURL=chunk-P6RJ43TC.js.map