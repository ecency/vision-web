import { getProxyBase, proxifyImageSrc } from './chunk-OVMLYJEC.js';
import { decodeDomImageSrc, trimTrailingSlash } from './chunk-GW4ON6ZY.js';

// src/methods/video.method.ts
function video(el) {
  const poster = el.getAttribute("poster");
  if (poster === null) {
    return;
  }
  const decoded = decodeDomImageSrc(poster);
  if (decoded.startsWith(`${trimTrailingSlash(getProxyBase())}/`)) {
    return;
  }
  const proxied = /^https?:\/\//i.test(decoded) ? proxifyImageSrc(decoded, 0, 0, "match", { forceProxy: true }) : "";
  if (proxied) {
    el.setAttribute("poster", proxied);
  } else {
    el.removeAttribute("poster");
  }
}

export { video };
//# sourceMappingURL=chunk-N277E6XN.js.map
//# sourceMappingURL=chunk-N277E6XN.js.map