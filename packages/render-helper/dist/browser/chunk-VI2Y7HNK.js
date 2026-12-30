import { text } from './chunk-PQBZLYPM.js';
import { mediaSource, video } from './chunk-FNRCZ6YC.js';
import { p } from './chunk-S6DHLIVP.js';
import { isHiddenElement } from './chunk-P2KDRBH5.js';
import { iframe } from './chunk-FMMUHQFH.js';
import { a } from './chunk-MJJLQGQ7.js';
import { img } from './chunk-SJKE6SHQ.js';
import { finishLongList } from './chunk-NTQFOSSQ.js';

// src/methods/traverse.method.ts
var MAX_TRAVERSE_DEPTH = 2e3;
function flattenToText(node) {
  if (node.nodeType !== 1) return;
  const text2 = node.textContent || "";
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
  if (text2 && node.ownerDocument) {
    node.appendChild(node.ownerDocument.createTextNode(text2));
  }
}
function traverse(node, forApp, depth = 0, state = { firstImageFound: false }, parentDomain = "ecency.com", seoContext, renderOptions) {
  if (!node || !node.childNodes) {
    return;
  }
  if (depth > MAX_TRAVERSE_DEPTH) {
    flattenToText(node);
    return;
  }
  let child = node.firstChild;
  while (child) {
    const next = child.nextSibling;
    const prev = child.previousSibling;
    if (child.nodeType === 1 && isHiddenElement(child)) {
      child = next;
      continue;
    }
    if (child.nodeName.toLowerCase() === "a") {
      a(child, forApp, parentDomain, seoContext, renderOptions);
    }
    if (child.nodeName.toLowerCase() === "iframe") {
      iframe(child, parentDomain, forApp, renderOptions);
    }
    if (child.nodeName === "#text") {
      text(child, forApp, renderOptions);
    }
    if (child.nodeName.toLowerCase() === "img") {
      img(child, state, forApp, renderOptions);
    }
    if (child.nodeName.toLowerCase() === "p") {
      p(child);
    }
    if (["video", "audio"].includes(child.nodeName.toLowerCase())) {
      mediaSource(child);
    }
    if (child.nodeName.toLowerCase() === "video") {
      video(child);
    }
    if (child.parentNode) {
      traverse(child, forApp, depth + 1, state, parentDomain, seoContext, renderOptions);
    } else {
      const possibleReplacement = next ? next.previousSibling : node.lastChild;
      const isRefusedIframePlaceholder = possibleReplacement?.nodeType === 1 && child.nodeName.toLowerCase() === "iframe" && possibleReplacement.getAttribute("class") === "unsupported-iframe";
      if (possibleReplacement && !isRefusedIframePlaceholder && possibleReplacement !== prev && possibleReplacement.parentNode === node) {
        traverse(possibleReplacement, forApp, depth + 1, state, parentDomain, seoContext, renderOptions);
      }
    }
    child = next;
  }
  finishLongList(node);
}

export { MAX_TRAVERSE_DEPTH, traverse };
//# sourceMappingURL=chunk-VI2Y7HNK.js.map
//# sourceMappingURL=chunk-VI2Y7HNK.js.map