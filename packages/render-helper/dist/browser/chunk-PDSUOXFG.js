import { lookupPostImage } from './chunk-6M2SLMF2.js';
import { createDoc } from './chunk-N7ENEIBV.js';
import { markdown2Html } from './chunk-G7JYTBI3.js';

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
//# sourceMappingURL=chunk-PDSUOXFG.js.map
//# sourceMappingURL=chunk-PDSUOXFG.js.map