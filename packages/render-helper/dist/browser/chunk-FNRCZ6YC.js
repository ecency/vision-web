import { getProxyBase, proxifyImageSrc } from './chunk-OVMLYJEC.js';
import { decodeDomImageSrc, trimTrailingSlash } from './chunk-KAORGK4J.js';

// src/methods/video.method.ts
var COMMON_TYPE = /^\s*(?:video|audio)\/(?:mp4|mpeg|mp3)\b/i;
var COMMON_FILE = /^[^?#]*\.(?:mp4|m4v|m4a|mp3)\s*(?:[?#]|$)/i;
function mediaSource(el) {
  if (isHttpUrl(el.getAttribute("src"))) {
    return;
  }
  let first;
  for (let child = el.firstChild; child; child = child.nextSibling) {
    if (child.nodeName.toLowerCase() !== "source") {
      continue;
    }
    const src = child.getAttribute("src");
    if (!isHttpUrl(src)) {
      continue;
    }
    if (COMMON_TYPE.test(child.getAttribute("type") ?? "") || COMMON_FILE.test(src)) {
      el.setAttribute("src", src);
      return;
    }
    first ?? (first = src);
  }
  if (first) {
    el.setAttribute("src", first);
  }
}
var isHttpUrl = (value) => /^\s*https?:\/\//i.test(value ?? "");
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

export { mediaSource, video };
//# sourceMappingURL=chunk-FNRCZ6YC.js.map
//# sourceMappingURL=chunk-FNRCZ6YC.js.map