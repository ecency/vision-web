import { lookupPostImage } from './chunk-S2BUYQAP.js';
import { createDoc } from './chunk-P3GI3HUN.js';
import { markdown2Html } from './chunk-H3OC3TYP.js';

// src/catch-post-image.ts
function firstRenderedImageSrc(obj) {
  const doc = createDoc(markdown2Html(obj));
  if (!doc) {
    return null;
  }
  const imgEls = doc.getElementsByTagName("img");
  for (let i = 0; i < imgEls.length; i++) {
    const src = imgEls[i].getAttribute("src");
    if (src) return src;
  }
  return null;
}
function catchPostImage(obj, width = 0, height = 0, format = "match", options = {}) {
  return lookupPostImage(obj, width, height, format, options.fast === true ? null : firstRenderedImageSrc);
}

export { catchPostImage };
//# sourceMappingURL=chunk-R6R6JXZT.js.map
//# sourceMappingURL=chunk-R6R6JXZT.js.map