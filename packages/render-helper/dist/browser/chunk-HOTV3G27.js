import { DOMParser as DOMParser$1 } from '@xmldom/xmldom';
export { XMLSerializer as XMLDOMSerializer } from '@xmldom/xmldom';

// src/consts/dom-parser.const.ts
var MAX_CHARS_AGAIN = 5e6;
function createParser(maxCharsAgain) {
  let left = 0;
  const parser = new DOMParser$1({
    onError(level, msg) {
      if (level === "error" && /^element parse error: (?!Error: (?:unexpected <|invalid tagName))/.test(msg) && --left < 0) {
        throw new Error("too many tags without an end");
      }
    }
  });
  const parse = parser.parseFromString.bind(parser);
  parser.parseFromString = (source, mimeType) => {
    left = maxCharsAgain / source.length;
    return parse(source, mimeType);
  };
  return parser;
}
var DOMParser = /* @__PURE__ */ createParser(MAX_CHARS_AGAIN);

export { DOMParser, createParser };
//# sourceMappingURL=chunk-HOTV3G27.js.map
//# sourceMappingURL=chunk-HOTV3G27.js.map