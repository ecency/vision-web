import { a } from './chunk-MJJLQGQ7.js';
import { canonicalEmbedSrc, isAllowedEmbedSrc } from './chunk-KXUWW436.js';
import { GONE_PLAYER_REGEX, YOUTUBE_EMBED_REGEX, BITCHUTE_REGEX, VIMEO_EMBED_REGEX, TWITCH_EMBED_REGEX, SPEAK_EMBED_REGEX, SPEAK_AUDIO_EMBED_REGEX, SPOTIFY_EMBED_REGEX, SOUNDCLOUD_EMBED_REGEX, TRUVVL_REGEX, LBRY_REGEX, ODYSEE_REGEX, SKATEHIVE_IPFS_REGEX, SKATEHYPE_EMBED_REGEX, ARCH_REGEX, RUMBLE_REGEX, BRIGHTEON_REGEX, BRAND_NEW_TUBE_REGEX, LOOM_EMBED_REGEX, AUREAL_EMBED_REGEX } from './chunk-NGJPMKHH.js';
import { stripQueryString, vimeoEmbedSrc } from './chunk-KAORGK4J.js';

// src/methods/iframe.method.ts
function iframe(el, parentDomain = "ecency.com", forApp = false, renderOptions) {
  if (!el || !el.parentNode) {
    return;
  }
  const src = trimAsciiWhitespace(el.getAttribute("src") || "");
  if (!src) {
    el.parentNode.removeChild(el);
    return;
  }
  if (GONE_PLAYER_REGEX.test(src)) {
    const link = el.ownerDocument.createElement("a");
    const href = src.replace(/^\/\//, "https://");
    link.textContent = href;
    link.setAttribute("href", href);
    el.parentNode.replaceChild(link, el);
    a(link, forApp, parentDomain);
    return;
  }
  const supported = applyProvider(el, src, parentDomain, forApp, renderOptions);
  if (!el.parentNode) {
    return;
  }
  if (supported) {
    const finalSrc = canonicalEmbedSrc(el.getAttribute("src") || "");
    if (isAllowedEmbedSrc(finalSrc)) {
      el.setAttribute("src", finalSrc);
      return;
    }
  }
  const replaceNode = el.ownerDocument.createElement("div");
  replaceNode.setAttribute("class", "unsupported-iframe");
  replaceNode.textContent = `(Unsupported ${src})`;
  el.parentNode.insertBefore(replaceNode, el);
  el.parentNode.removeChild(el);
}
var isAsciiWhitespace = (c) => c === 9 || c === 10 || c === 12 || c === 13 || c === 32;
function trimAsciiWhitespace(value) {
  let start = 0;
  let end = value.length;
  while (start < end && isAsciiWhitespace(value.charCodeAt(start))) start++;
  while (end > start && isAsciiWhitespace(value.charCodeAt(end - 1))) end--;
  return value.slice(start, end);
}
var YOUTUBE_PLAYER_PARAMS = [
  ["list", /^[\w-]{1,64}$/],
  ["start", /^\d{1,7}$/],
  ["end", /^\d{1,7}$/]
];
function youtubePlayerQuery(src) {
  const params = new URLSearchParams(/\?([^#]*)/.exec(src)?.[1] ?? "");
  const kept = YOUTUBE_PLAYER_PARAMS.filter(([name, valid]) => valid.test(params.get(name) ?? "")).map(([name]) => `${name}=${params.get(name)}`);
  return kept.length > 0 ? `?${kept.join("&")}` : "";
}
function applyProvider(el, src, parentDomain, forApp, renderOptions) {
  if (!el.parentNode) {
    return false;
  }
  const ytMatch = src.match(YOUTUBE_EMBED_REGEX);
  if (ytMatch) {
    const query = youtubePlayerQuery(src);
    let stripped = stripQueryString(src);
    if (!/^(https?:)?\/\/www\./i.test(stripped)) {
      stripped = stripped.replace(/^(https?:)?\/\/(?:m\.)?youtube\.com/i, "https://www.youtube.com");
    }
    stripped = stripped.replace(/^((?:https?:)?\/\/[^/]+)\/embed\//i, "$1/embed/");
    el.setAttribute("src", stripped + query);
    if (ytMatch[2].toLowerCase() === "shorts") {
      const shortId = stripped.match(/\/shorts\/([A-Za-z0-9_-]{11})\/?(?=[?#]|$)/i);
      if (!shortId) {
        return false;
      }
      el.setAttribute("src", `https://www.youtube.com/embed/${shortId[1]}${query}`);
      el.setAttribute("class", "portrait-embed");
    }
    return true;
  }
  const bcMatch = src.match(BITCHUTE_REGEX);
  if (bcMatch) {
    el.setAttribute("src", `https://www.bitchute.com/embed/${bcMatch[1]}/`);
    return true;
  }
  const m = src.match(VIMEO_EMBED_REGEX);
  if (m && m.length === 2) {
    el.setAttribute("src", vimeoEmbedSrc(m[1], src));
    return true;
  }
  if (src.match(TWITCH_EMBED_REGEX)) {
    const [base, query = ""] = src.split("#")[0].split("?");
    const written = query.split("&").filter(Boolean);
    const isParent = (param) => /^parent(?:=|$)/i.test(param);
    const at = written.findIndex(isParent);
    const params = written.filter((param, i) => i === at || !isParent(param));
    params[at === -1 ? params.length : at] = `parent=${parentDomain}`;
    if (!params.some((param) => param.startsWith("autoplay="))) {
      params.push("autoplay=false");
    }
    el.setAttribute("src", `${base}?${params.join("&")}`);
    return true;
  }
  if (src.match(SPEAK_EMBED_REGEX)) {
    let normalizedSrc = src.replace(/(?:play\.)?3speak\.[a-z]+/i, "play.3speak.tv");
    normalizedSrc = normalizedSrc.replace(/\/embed\?/, "/watch?");
    const hasMode = /[?&]mode=/.test(normalizedSrc);
    if (!hasMode) {
      normalizedSrc = `${normalizedSrc}&mode=iframe`;
    }
    const hasAutoplay = /[?&]autoplay=/.test(normalizedSrc);
    let s;
    if (renderOptions?.embedVideosDirectly) {
      s = hasAutoplay ? normalizedSrc.replace(/([?&]autoplay=)[^&]*/i, "$1false") : `${normalizedSrc}&autoplay=false`;
    } else {
      s = hasAutoplay ? normalizedSrc : `${normalizedSrc}&autoplay=true`;
    }
    if (forApp && !/[?&]layout=/.test(s)) {
      s = `${s}&layout=mobile`;
    }
    el.setAttribute("src", s);
    el.setAttribute("class", "speak-iframe");
    return true;
  }
  if (src.match(SPEAK_AUDIO_EMBED_REGEX)) {
    let normalizedSrc = src;
    if (!/[?&]iframe=/.test(normalizedSrc)) {
      normalizedSrc = `${normalizedSrc}&iframe=1`;
    }
    if (!/[?&]mode=/.test(normalizedSrc)) {
      normalizedSrc = `${normalizedSrc}&mode=compact`;
    }
    el.setAttribute("src", normalizedSrc);
    el.setAttribute("class", "speak-audio-iframe");
    el.setAttribute("frameborder", "0");
    el.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups");
    return true;
  }
  if (src.match(SPOTIFY_EMBED_REGEX)) {
    el.setAttribute("src", src);
    el.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups");
    el.setAttribute("frameborder", "0");
    return true;
  }
  if (src.match(SOUNDCLOUD_EMBED_REGEX)) {
    const match = src.match(/url=(.+?)(?:&|$)/);
    if (match && match[1]) {
      const s = `https://w.soundcloud.com/player/?url=${match[1]}&auto_play=false&hide_related=false&show_comments=true&show_user=true&show_reposts=false&visual=true`;
      el.setAttribute("src", s);
    }
    return true;
  }
  if (src.match(TRUVVL_REGEX)) {
    el.setAttribute("src", src);
    el.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups");
    el.setAttribute("frameborder", "0");
    el.setAttribute("class", "portrait-embed");
    el.setAttribute("allowfullscreen", "true");
    return true;
  }
  if (src.match(LBRY_REGEX)) {
    el.setAttribute("src", src);
    el.setAttribute("frameborder", "0");
    return true;
  }
  if (src.match(ODYSEE_REGEX)) {
    el.setAttribute("src", src);
    el.setAttribute("frameborder", "0");
    return true;
  }
  if (src.match(SKATEHIVE_IPFS_REGEX)) {
    const video = el.ownerDocument.createElement("video");
    video.setAttribute("src", src);
    video.setAttribute("controls", "");
    el.parentNode.insertBefore(video, el);
    el.parentNode.removeChild(el);
    return true;
  }
  if (src.match(SKATEHYPE_EMBED_REGEX)) {
    const normalizedSrc = src.replace(/^(https?:)?\/\//i, "https://");
    el.setAttribute("src", normalizedSrc);
    el.setAttribute("frameborder", "0");
    el.setAttribute("allowfullscreen", "true");
    return true;
  }
  if (src.match(ARCH_REGEX)) {
    el.setAttribute("src", src);
    return true;
  }
  if (src.match(RUMBLE_REGEX)) {
    el.setAttribute("src", src);
    el.setAttribute("frameborder", "0");
    return true;
  }
  const bnMatch = src.match(BRIGHTEON_REGEX);
  if (bnMatch) {
    el.setAttribute("src", `https://www.brighteon.com/embed/${bnMatch[2]}`);
    el.setAttribute("frameborder", "0");
    return true;
  }
  if (src.match(BRAND_NEW_TUBE_REGEX)) {
    el.setAttribute("src", src);
    el.setAttribute("frameborder", "0");
    return true;
  }
  if (src.match(LOOM_EMBED_REGEX)) {
    el.setAttribute("src", src);
    el.setAttribute("frameborder", "0");
    return true;
  }
  if (src.match(AUREAL_EMBED_REGEX)) {
    const normalizedSrc = src.startsWith("//") ? `https:${src}` : src;
    el.setAttribute("src", normalizedSrc);
    el.setAttribute("frameborder", "0");
    return true;
  }
  return false;
}

export { iframe };
//# sourceMappingURL=chunk-FMMUHQFH.js.map
//# sourceMappingURL=chunk-FMMUHQFH.js.map