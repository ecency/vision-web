import { isHiddenElement } from './chunk-P2KDRBH5.js';

// src/methods/text-direction.ts
var DIRECTED = /[\p{L}\u200e\u200f\u061c]/u;
var RIGHT_TO_LEFT = /[\u0590-\u08ff\u200f\ufb1d-\ufdff\ufe70-\ufeff\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;
function directionOf(text) {
  const first = DIRECTED.exec(text);
  return first ? RIGHT_TO_LEFT.test(first[0]) ? "rtl" : "ltr" : void 0;
}
var HEADING = /^h[1-6]$/;
var DIRECTED_BLOCK = /^(?:ul|ol|li|table|td|th|blockquote|pre)$/;
function directedBlocks(root) {
  const blocks = [];
  let parent;
  let waiting = [];
  let node = root;
  while (node) {
    const name = node.nodeName.toLowerCase();
    if (node.nodeType === 1 && (HEADING.test(name) || DIRECTED_BLOCK.test(name))) {
      parent = { el: node, name, parent, direction: "ltr" };
      blocks.push(parent);
      waiting.push(parent);
    } else if (node.nodeType === 3 && waiting.length > 0) {
      const first = directionOf(node.nodeValue ?? "");
      if (first) {
        for (const block of waiting) block.first = first;
        waiting = [];
      }
    }
    let next = node.nodeType === 1 && isHiddenElement(node) ? null : node.firstChild;
    while (node && !next) {
      if (parent?.el === node) {
        if (waiting[waiting.length - 1] === parent) waiting.pop();
        parent = parent.parent;
      }
      if (node === root) return blocks;
      next = node.nextSibling;
      if (!next) node = node.parentNode;
    }
    node = next;
  }
  return blocks;
}
function directText(root) {
  for (const block of directedBlocks(root)) {
    const { el, name, parent, first } = block;
    const inherited = parent?.direction ?? "ltr";
    if (HEADING.test(name)) {
      const written = (el.getAttribute("dir") ?? "").toLowerCase();
      if (written) {
        block.direction = written === "rtl" || written === "ltr" ? written : first ?? inherited;
        continue;
      }
    } else {
      el.removeAttribute("dir");
    }
    block.direction = name === "pre" ? "ltr" : first ?? inherited;
    if (name === "li" && hasParagraph(el)) block.direction = inherited;
    if (block.direction !== inherited) el.setAttribute("dir", block.direction);
  }
}
function hasParagraph(item) {
  let child = item.firstChild;
  while (child && child.nodeType !== 1) child = child.nextSibling;
  return child?.nodeName.toLowerCase() === "p";
}

export { directText };
//# sourceMappingURL=chunk-PTIWERBW.js.map
//# sourceMappingURL=chunk-PTIWERBW.js.map