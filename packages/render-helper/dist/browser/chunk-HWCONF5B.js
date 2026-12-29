import { XMLDOMSerializer } from './chunk-HOTV3G27.js';

// src/methods/get-inner-html.method.ts
function getSerializedInnerHTML(node) {
  const serializer = new XMLDOMSerializer();
  if (node.childNodes[0]) {
    return serializer.serializeToString(node.childNodes[0]);
  }
  return "";
}

export { getSerializedInnerHTML };
//# sourceMappingURL=chunk-HWCONF5B.js.map
//# sourceMappingURL=chunk-HWCONF5B.js.map