// src/methods/replace-in-long-list.ts
var LONG_LIST = 200;
var behind = /* @__PURE__ */ new WeakSet();
function replaceInLongList(node, replacement) {
  const parent = node.parentNode;
  if (!parent) return;
  const doc = parent.ownerDocument;
  if (!doc?._inc || !behind.has(parent) && parent.childNodes.length < LONG_LIST) {
    parent.insertBefore(replacement, node);
    parent.removeChild(node);
    return;
  }
  const version = doc._inc;
  doc._inc = 0;
  try {
    parent.insertBefore(replacement, node);
    parent.removeChild(node);
  } finally {
    doc._inc = version + 2;
  }
  behind.add(parent);
}
function finishLongList(parent) {
  if (!behind.delete(parent) || !parent.ownerDocument) return;
  const last = parent.appendChild(parent.ownerDocument.createTextNode(""));
  parent.removeChild(last);
}

export { finishLongList, replaceInLongList };
//# sourceMappingURL=chunk-NTQFOSSQ.js.map
//# sourceMappingURL=chunk-NTQFOSSQ.js.map