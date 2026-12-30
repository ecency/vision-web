'use strict';

var entities$1 = require('entities');
var xmldom = require('@xmldom/xmldom');
var xss = require('xss');
var querystring = require('querystring');
var lruCache = require('lru-cache');
var htmlparser2 = require('htmlparser2');
var domSerializerModule = require('dom-serializer');

function _interopDefault (e) { return e && e.__esModule ? e : { default: e }; }

function _interopNamespace(e) {
  if (e && e.__esModule) return e;
  var n = Object.create(null);
  if (e) {
    Object.keys(e).forEach(function (k) {
      if (k !== 'default') {
        var d = Object.getOwnPropertyDescriptor(e, k);
        Object.defineProperty(n, k, d.get ? d : {
          enumerable: true,
          get: function () { return e[k]; }
        });
      }
    });
  }
  n.default = e;
  return Object.freeze(n);
}

var xss__default = /*#__PURE__*/_interopDefault(xss);
var querystring__default = /*#__PURE__*/_interopDefault(querystring);
var htmlparser2__namespace = /*#__PURE__*/_interopNamespace(htmlparser2);
var domSerializerModule__namespace = /*#__PURE__*/_interopNamespace(domSerializerModule);

// src/helper.ts
var LEADING_ZEROS_DEC = /&#0+(?=[0-9])/g;
var LEADING_ZEROS_HEX = /&#x0+(?=[0-9a-f])/gi;
var OVERLONG_NUMERIC_REF = /&#(?:x[0-9a-f]{256,}|[0-9]{309,});?/gi;
function guardNumericRefs(value) {
  return value.replace(LEADING_ZEROS_DEC, "&#").replace(LEADING_ZEROS_HEX, (m) => m.slice(0, 3)).replace(OVERLONG_NUMERIC_REF, "\uFFFD");
}
function decodeEntities(value) {
  const safe = guardNumericRefs(value);
  try {
    return entities$1.decodeHTML(safe);
  } catch {
    return safe;
  }
}
function decodeAttributeEntities(value) {
  const safe = guardNumericRefs(value);
  try {
    return entities$1.decodeHTMLAttribute(safe);
  } catch {
    return safe;
  }
}
function decodeImageSrc(src) {
  return decodeDomImageSrc(decodeEntities(src));
}
var LEGACY_ENCODED_INNER_RE = /^https?:\/\/(?:images\.hive\.blog|steemitimages\.com|images\.ecency\.com|i\.ecency\.com)\/\d+x\d+\/https?(?::%2F%2F|%3A%2F%2F|%3A\/\/)/i;
function decodeDomImageSrc(raw) {
  const src = raw.trim();
  try {
    const full = decodeURIComponent(src);
    if (LEGACY_ENCODED_INNER_RE.test(src)) return full.trim();
    return decodeURI(src.replace(/%25/gi, "%2525")).trim();
  } catch {
    return src.trim();
  }
}
var COMPLETE_REFERENCE = /&(?:#\d{1,7}|#x[\da-f]{1,6}|[a-z][a-z\d]{1,31});/gi;
var IMAGE_EXT_G = /\.(?:tiff?|jpe?g|gif|png|svg|ico|heic|webp|arw)/gi;
var TRAILING_PUNCTUATION = ".,;:!)]}*_~";
function imageUrlEnd(token) {
  let contentEnd = token.length;
  if (!/[?#]/.test(token)) {
    while (contentEnd > 0 && TRAILING_PUNCTUATION.includes(token[contentEnd - 1])) contentEnd--;
  } else {
    let open = 0;
    let unmatchedTail = 0;
    for (let i2 = 0; i2 < token.length; i2++) {
      if (token[i2] === "(") {
        open++;
        unmatchedTail = 0;
      } else if (token[i2] === ")") {
        if (open > 0) {
          open--;
          unmatchedTail = 0;
        } else {
          unmatchedTail++;
        }
      } else {
        unmatchedTail = 0;
      }
    }
    contentEnd -= unmatchedTail;
  }
  IMAGE_EXT_G.lastIndex = 0;
  let m;
  while ((m = IMAGE_EXT_G.exec(token)) !== null) {
    const at = m.index + m[0].length;
    if (at > contentEnd) continue;
    if (at < contentEnd && (/[a-z\d]/i.test(token[at]) || token[at] === "." && /[a-z]/i.test(token[at + 1] ?? ""))) continue;
    return contentEnd;
  }
  return -1;
}
function decodeCompleteReferences(value) {
  return value.replace(COMPLETE_REFERENCE, (reference) => {
    try {
      return entities$1.decodeHTMLStrict(guardNumericRefs(reference));
    } catch {
      return reference;
    }
  });
}
function hasAmpSentinel(body) {
  return /[\uE000\uE001]|%EE%80%8[01]|&#x0*e00[01];|&#0*5734[45];/i.test(body);
}
var MD_ESCAPE_RE = /\\([\\!"#$%&'()*+,./:;<=>?@[\]^_`{|}~-])/g;
function unescapeDestination(src, ampEscapes2 = true) {
  return src.replace(MD_ESCAPE_RE, (_m, c) => c === "&" && ampEscapes2 ? "&amp;" : c);
}
function rawBodySource(src, destination = false, ampEscapes2 = true) {
  const unescaped = destination ? unescapeDestination(src, ampEscapes2) : src.replace(/\\&/g, "&amp;");
  return decodeCompleteReferences(unescaped);
}
function escapeAttrValue(value) {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\t/g, "&#9;").replace(/\n/g, "&#10;").replace(/\r/g, "&#13;");
}
function isSpaceChar(c) {
  return c === 32 || c === 9 || c === 10 || c === 13 || c === 12;
}
function isAsciiLetter(c) {
  return c >= 65 && c <= 90 || c >= 97 && c <= 122;
}
function isTagNameChar(c) {
  return isAsciiLetter(c) || c >= 48 && c <= 57;
}
function isAttrNameChar(c) {
  return isAsciiLetter(c) || c >= 48 && c <= 57 || c === 45 || c === 95 || c === 58 || c === 46;
}
var MAX_ATTRIBUTES = 100;
function removeDuplicateAttributes(html) {
  const n = html.length;
  const lastGt = html.lastIndexOf(">");
  const scanBudget = 4 * n + 4096;
  let wasted = 0;
  let out = "";
  let i2 = 0;
  while (i2 < n) {
    const lt = html.indexOf("<", i2);
    if (lt < 0) {
      out += html.slice(i2);
      break;
    }
    out += html.slice(i2, lt);
    if (lt > lastGt) {
      out += html.slice(lt);
      break;
    }
    if (lt + 1 >= n || !isAsciiLetter(html.charCodeAt(lt + 1))) {
      out += "<";
      i2 = lt + 1;
      continue;
    }
    let p2 = lt + 1;
    while (p2 < n && isTagNameChar(html.charCodeAt(p2))) p2++;
    const tagName = html.slice(lt + 1, p2);
    if (p2 >= n || !isSpaceChar(html.charCodeAt(p2))) {
      out += "<";
      i2 = lt + 1;
      continue;
    }
    const attrs = [];
    const seen = /* @__PURE__ */ new Set();
    let q = p2;
    while (q < n) {
      while (q < n && isSpaceChar(html.charCodeAt(q))) q++;
      if (q >= n) break;
      const ch = html.charCodeAt(q);
      if (ch === 62) break;
      if (ch === 47 && q + 1 < n && html.charCodeAt(q + 1) === 62) break;
      const nameStart = q;
      while (q < n && isAttrNameChar(html.charCodeAt(q))) q++;
      if (q === nameStart) {
        q++;
        continue;
      }
      const attrName = html.slice(nameStart, q);
      let r = q;
      while (r < n && isSpaceChar(html.charCodeAt(r))) r++;
      let valueEnd = q;
      let rawValue = null;
      if (r < n && html.charCodeAt(r) === 61) {
        r++;
        while (r < n && isSpaceChar(html.charCodeAt(r))) r++;
        if (r < n) {
          const v = html.charCodeAt(r);
          if (v === 34 || v === 39) {
            const quote = html[r];
            const end = html.indexOf(quote, r + 1);
            if (end < 0) {
              const gt = html.indexOf(">", r + 1);
              valueEnd = gt < 0 ? n : gt;
            } else {
              valueEnd = end + 1;
              rawValue = html.slice(r + 1, end);
            }
          } else {
            let s = r;
            while (s < n) {
              const k = html.charCodeAt(s);
              if (isSpaceChar(k) || k === 62) break;
              s++;
            }
            valueEnd = s;
            rawValue = html.slice(r, s);
          }
        } else {
          valueEnd = r;
        }
      }
      const fullAttr = html.slice(nameStart, valueEnd);
      q = valueEnd;
      const key = attrName.toLowerCase();
      if (!seen.has(key) && seen.size < MAX_ATTRIBUTES) {
        seen.add(key);
        const value = rawValue === null ? null : escapeAttrValue(decodeAttributeEntities(rawValue.replace(/\r\n?|[\n\t]/g, " ")));
        attrs.push(
          value === null || value === rawValue ? key + fullAttr.slice(attrName.length) : `${key}="${value}"`
        );
      }
    }
    let selfClose = false;
    if (q < n && html.charCodeAt(q) === 47) {
      selfClose = true;
      q++;
    }
    if (q >= n || html.charCodeAt(q) !== 62) {
      wasted += q - lt;
      if (wasted > scanBudget) {
        out += html.slice(lt);
        break;
      }
      out += "<";
      i2 = lt + 1;
      continue;
    }
    q++;
    const attrsJoined = attrs.length > 0 ? " " + attrs.join(" ") : "";
    out += "<" + tagName + attrsJoined + (selfClose ? " /" : "") + ">";
    i2 = q;
  }
  return out;
}
function hashBody(body) {
  const s = typeof body === "string" ? body : "";
  let h = 2166136261;
  for (let i2 = 0; i2 < s.length; i2++) {
    h ^= s.charCodeAt(i2);
    h = Math.imul(h, 16777619);
  }
  return `${s.length}.${(h >>> 0).toString(36)}`;
}
var bodyHashes = /* @__PURE__ */ new WeakMap();
function entryBodyHash(entry) {
  const body = entry.body;
  if (typeof body !== "string" || typeof entry !== "object" || entry === null) {
    return hashBody(body);
  }
  const stored = bodyHashes.get(entry);
  if (stored && stored.body === body) {
    return stored.hash;
  }
  const hash = hashBody(body);
  bodyHashes.set(entry, { body, hash });
  return hash;
}
function makeEntryCacheKey(entry) {
  return `${entry.author}-${entry.permlink}-${entry.last_update}-${entry.updated}-${entryBodyHash(entry)}`;
}
function stripHtmlTags(s) {
  const n = s.length;
  let out = "";
  let i2 = 0;
  while (i2 < n) {
    const lt = s.indexOf("<", i2);
    if (lt < 0) {
      out += s.slice(i2);
      break;
    }
    out += s.slice(i2, lt);
    const gt = s.indexOf(">", lt + 1);
    if (gt < 0) {
      out += s.slice(lt);
      break;
    }
    if (gt === lt + 1) {
      out += s.slice(lt, gt + 1);
      i2 = gt + 1;
      continue;
    }
    i2 = gt + 1;
  }
  return out;
}
function trimTrailingSlash(s) {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 47) end--;
  return s.slice(0, end);
}
function stripQueryString(s) {
  const q = s.indexOf("?");
  return q >= 0 && q < s.length - 1 ? s.slice(0, q) : s;
}
function isHtmlWhitespace(c) {
  return c === 32 || c === 9 || c === 10 || c === 13 || c === 12;
}
function moveBlockClosingTagOutOfParagraph(html, blockTags) {
  const n = html.length;
  let out = "";
  let i2 = 0;
  while (i2 < n) {
    const pStart = html.indexOf("</p>", i2);
    if (pStart < 0) {
      out += html.slice(i2);
      break;
    }
    if (pStart === i2 || html.charCodeAt(pStart - 1) !== 62) {
      out += html.slice(i2, pStart + 4);
      i2 = pStart + 4;
      continue;
    }
    const closingStart = html.lastIndexOf("</", pStart - 2);
    if (closingStart < i2) {
      out += html.slice(i2, pStart + 4);
      i2 = pStart + 4;
      continue;
    }
    const tagName = html.slice(closingStart + 2, pStart - 1).toLowerCase();
    if (!blockTags.has(tagName)) {
      out += html.slice(i2, pStart + 4);
      i2 = pStart + 4;
      continue;
    }
    let k = closingStart;
    while (k > i2 && isHtmlWhitespace(html.charCodeAt(k - 1))) k--;
    if (k - 4 >= i2 && html.slice(k - 4, k).toLowerCase() === "<br>") {
      k -= 4;
      while (k > i2 && isHtmlWhitespace(html.charCodeAt(k - 1))) k--;
    }
    out += html.slice(i2, k) + "</p>" + html.slice(closingStart, pStart);
    i2 = pStart + 4;
  }
  return out;
}
function extractYtStartTime(url) {
  try {
    const urlObj = new URL(url);
    const params = new URLSearchParams(urlObj.search);
    const m = /^(?:(\d{1,7})h)?(?:(\d{1,7})m)?(?:(\d{1,7})s?)?$/i.exec(params.get("t") || "");
    if (m && (m[1] || m[2] || m[3])) {
      const seconds = +(m[1] || 0) * 3600 + +(m[2] || 0) * 60 + +(m[3] || 0);
      if (seconds <= 9999999) return "" + seconds;
    }
    const start = params.get("start") || "";
    return /^\d{1,7}$/.test(start) ? "" + +start : "";
  } catch (error) {
    return "";
  }
}
function youtubeEmbedSrc(vid, startTime, autoplay) {
  const params = [];
  if (autoplay) params.push("autoplay=1");
  if (Number(startTime) > 0) params.push(`start=${startTime}`);
  return `https://www.youtube.com/embed/${vid}${params.length > 0 ? `?${params.join("&")}` : ""}`;
}
function vimeoEmbedSrc(id, address, hash) {
  const h = hash ?? /[?&]h=([\da-f]{6,})(?:[&#]|$)/i.exec(address)?.[1];
  return `https://player.vimeo.com/video/${id}${h ? `?h=${h}` : ""}`;
}
var escapeText = (text3) => text3.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
var unescapeAmp = (text3) => text3.replace(/&amp;/g, "&");
function youtubeVideoLinkClass(matchedUrl) {
  const base = "markdown-video-link markdown-video-link-youtube";
  return /youtube\.com\/shorts\//i.test(matchedUrl) ? `${base} markdown-video-link-youtube-portrait` : base;
}
function sanitizePermlink(permlink) {
  if (!permlink || typeof permlink !== "string") {
    return "";
  }
  const [withoutQuery] = permlink.split("?");
  const [cleaned] = withoutQuery.split("#");
  return cleaned;
}
function isValidPermlink(permlink) {
  const sanitized = sanitizePermlink(permlink);
  if (!sanitized) {
    return false;
  }
  const isImage = /\.(jpg|jpeg|png|webp|gif|svg)$/i.test(sanitized);
  const isCleanFormat = /^[a-z0-9-]+$/.test(sanitized);
  return isCleanFormat && !isImage;
}
var LABEL_REGEX = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;
function isValidUsername(username) {
  if (!username || typeof username !== "string") return false;
  if (username.length > 16) return false;
  const labels = username.split(".");
  return labels.every((label) => {
    return label.length >= 3 && label.length <= 16 && /^[a-z]/.test(label) && // must start with a letter
    LABEL_REGEX.test(label) && // a-z0-9, hyphens, no start/end hyphen
    !label.includes("..");
  });
}
function commentInHash(address) {
  const hash = address.indexOf("#@");
  const comment2 = hash === -1 ? null : /^#@([^/]+)\/([^/?#]+)\/?(?:\?|$)/.exec(address.slice(hash));
  return comment2 && isValidUsername(comment2[1]) && isValidPermlink(comment2[2]) ? { author: comment2[1], permlink: comment2[2] } : null;
}
function addressedPost(author, rest) {
  return commentInHash(rest) ?? { author, permlink: trimTrailingSlash(sanitizePermlink(rest)) };
}
function withoutLoneSurrogates(text3) {
  return text3.replace(/[\ud800-\udbff][\udc00-\udfff]|[\ud800-\udfff]/g, (c) => c.length === 2 ? c : "\uFFFD");
}
function uriNormalized(url) {
  try {
    url = decodeURI(url);
  } catch {
  }
  return encodeURI(url);
}
var PLAIN_UNSAFE = /[\s\u0000-\u001f\u007f"<>[\\\]^`{|}]/;
var PLAIN_UNSAFE_ALL = new RegExp(PLAIN_UNSAFE.source, "g");
function plainDestination(url) {
  if (!PLAIN_UNSAFE.test(url)) return url;
  if (/%(?![\da-f]{2})/i.test(url)) return uriNormalized(url);
  return url.replace(PLAIN_UNSAFE_ALL, (c) => encodeURIComponent(c));
}
var LEO_LINK_PREFIXES = [
  "https://leofinance.io/threads/view/",
  "https://leofinance.io/posts/",
  "https://leofinance.io/threads/",
  "https://inleo.io/threads/view/",
  "https://inleo.io/posts/",
  "https://inleo.io/threads/"
];
function internalizeLeoLinks(input) {
  for (const prefix of LEO_LINK_PREFIXES) input = input.split(prefix).join("/@");
  return input;
}

// src/consts/white-list.const.ts
var WHITE_LIST = [
  "ecency.com",
  "hive.blog",
  "peakd.com",
  "snapie.io",
  "hivesuite.app",
  "travelfeed.io",
  "dapplr.in",
  "leofinance.io",
  "inleo.io",
  "proofofbrain.io",
  "stemgeeks.net",
  "hiveblockexplorer.com",
  "proofofbrain.blog",
  "weedcash.network",
  "dapplr.in",
  "liketu.com",
  "bilpcoin.com",
  "inji.com",
  // WorldMapPin, the travel map (#2167). Its /p/<permlink> post links carry no
  // author, so only /@user and /@user/permlink forms become internal.
  "worldmappin.com"
];

// src/consts/section-list.const.ts
var SECTION_LIST = [
  "wallet",
  "feed",
  "followers",
  "following",
  "points",
  "communities",
  "posts",
  "blog",
  "comments",
  "replies",
  "settings",
  "engine",
  "permissions",
  "referrals",
  "payout",
  "activities",
  "spk",
  "trail",
  "insights",
  "notifications"
];
var COMMUNITY_SECTION_LIST = [
  "created",
  "trending",
  "hot",
  "payout",
  "promoted",
  "muted",
  "activities",
  "roles",
  "subscribers",
  "recap"
];

// src/consts/regexes.const.ts
var IMG_REGEX = /(https?:\/\/.*\.(?:tiff?|jpe?g|gif|png|svg|ico|heic|webp|arw))(.*)/gim;
var IPFS_REGEX = /^https?:\/\/[^/]+\/(ip[fn]s)\/([^/?#]+)/gim;
var POST_REGEX = /^https?:\/\/([^/]+)\/([^/]+)\/(@[\w.\d-]+)\/(.+)$/i;
var CCC_REGEX = /^https?:\/\/(.*)\/ccc\/([\w.\d-]+)\/(.*)/i;
var MENTION_REGEX = /^https?:\/\/(.*)\/(@[\w.\d-]+)$/i;
var TOPIC_REGEX = /^https?:\/\/(.*)\/(trending|hot|created|promoted|muted|payout)\/(.*)$/i;
var INTERNAL_MENTION_REGEX = /^\/@[\w.\d-]+$/i;
var INTERNAL_TOPIC_REGEX = /^\/(trending|hot|created|promoted|muted|payout)\/(.*)$/i;
var INTERNAL_POST_TAG_REGEX = /^(.+?)\/(@[\w.\d-]+)\/(.*)$/i;
var INTERNAL_POST_REGEX = /^\/(@[\w.\d-]+)\/(.*)$/i;
var CUSTOM_COMMUNITY_REGEX = /^https?:\/\/(.*)\/c\/(hive-\d+)(.*)/i;
var YOUTUBE_REGEX = /(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|shorts\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/i;
var YOUTUBE_EMBED_REGEX = /^(https?:)?\/\/(?:www\.|m\.)?youtube\.com\/(embed|shorts)\/.*/i;
var VIMEO_REGEX = /(https?:\/\/)?(www\.)?(?:vimeo)\.com.*(?:videos|video|channels|)\/([\d]+)/i;
var VIMEO_UNLISTED_REGEX = /^https?:\/\/(?:www\.)?vimeo\.com\/(\d+)\/([\da-f]{6,})\/?(?:[?#]|$)/i;
var VIMEO_EMBED_REGEX = /https:\/\/player\.vimeo\.com\/video\/([0-9]+)(?:$|[?#])/;
var BITCHUTE_REGEX = /^(?:https?:\/\/)?(?:www\.)?bitchute\.com\/(?:video|embed)\/([a-z0-9_-]+)/i;
var TWITCH_REGEX = /https?:\/\/(?:www\.)?twitch\.tv\/(?!directory(?:[/?#]|$))(?:(videos)\/)?([a-zA-Z0-9][\w]{3,24})(?!\w|\/clip\/)/i;
var GONE_PLAYER_REGEX = /^(?:https?:)?\/\/(?:emb\.d\.tube\/#!|www\.vimm\.tv|(?:[a-z\d-]+\.)+dapplr\.in\/file\/dapplr-videos)\/./i;
var TRUVVL_REGEX = /^https?:\/\/embed\.truvvl\.com\/(@[\w.\d-]+)\/(.*)/i;
var LBRY_REGEX = /^(https?:)?\/\/lbry\.tv\/\$\/embed\/[^?#]+(?:$|[?#])/i;
var ODYSEE_REGEX = /^(https?:)?\/\/odysee\.com\/(?:\$|%24)\/embed\/[^?#]+(?:$|[?#])/i;
var ODYSEE_WATCH_REGEX = /^(?:https?:)?\/\/odysee\.com\/(@[^/?#\s:"'<>\\]+:[^/?#\s:"'<>\\]+\/[^/?#\s:"'<>\\]+:[^/?#\s:"'<>\\]+|[^@/?#\s:"'<>\\][^/?#\s:"'<>\\]*:[^/?#\s:"'<>\\]+)(?:$|[?#])/i;
var SKATEHIVE_IPFS_REGEX = /^https?:\/\/ipfs\.skatehive\.app\/ipfs\/([^/?#]+)/i;
var SKATEHYPE_EMBED_REGEX = /^(https?:)?\/\/(www\.)?skatehype\.com\/ifplay\.php\?v=\d+(?:$|[&#])/i;
var ARCH_REGEX = /^(https?:)?\/\/archive\.org\/embed\/[^/?#]+(?:$|[?#])/i;
var SPEAK_REGEX = /(?:https?:\/\/(?:(?:play\.)?3speak\.([a-z]+)\/watch\?v=)|(?:(?:play\.)?3speak\.([a-z]+)\/embed\?v=))([A-Za-z0-9_\-\.\/]+)(&.*)?/i;
var SPEAK_EMBED_REGEX = /^(https?:)?\/\/(?:play\.)?3speak\.([a-z]+)\/(?:embed|watch)\?.+$/i;
var SPEAK_AUDIO_REGEX = /https?:\/\/audio\.3speak\.tv\/play\?[^\s]+/i;
var SPEAK_AUDIO_EMBED_REGEX = /^https?:\/\/audio\.3speak\.tv\/play\?.+$/i;
var LIKETU_AUDIO_REGEX = /^https?:\/\/cdn\.liketu\.com\/.+\.(?:webm|mp3|m4a|ogg|wav)(?:\?.*)?$/i;
var TWITTER_REGEX = /(?:https?:\/\/(?:(?:twitter\.com\/(.*?)\/status\/(.*))))/gi;
var SPOTIFY_REGEX = /^https:\/\/open\.spotify\.com\/playlist\/(.*)?$/gi;
var RUMBLE_REGEX = /^https:\/\/rumble\.com\/embed\/([a-zA-Z0-9-]+)\/\?pub=\w+/;
var BRIGHTEON_REGEX = /^https?:\/\/(www\.)?brighteon\.com\/(?:embed\/)?(.*[0-9].*)/i;
var SPOTIFY_EMBED_REGEX = /^https:\/\/open\.spotify\.com\/(embed|embed-podcast)\/(playlist|show|episode|track|album)\/([^/?#]+)(?:$|[?#])/i;
var SOUNDCLOUD_EMBED_REGEX = /^https:\/\/w\.soundcloud\.com\/player\/\?[^#]+$/i;
var TWITCH_EMBED_REGEX = /^(https?:)?\/\/player\.twitch\.tv\/(?:\?[^/]+)?$/i;
var BRAND_NEW_TUBE_REGEX = /^https:\/\/brandnewtube\.com\/embed\/[a-z0-9]+$/i;
var LOOM_REGEX = /^(https?:)?\/\/www\.loom\.com\/share\/([^/?#]+)(?:$|[?#])/i;
var LOOM_EMBED_REGEX = /^(https?:)?\/\/www\.loom\.com\/embed\/([^/?#]+)(?:$|[?#])/i;
var AUREAL_EMBED_REGEX = /^(https?:)?\/\/(www\.)?(?:aureal-embed)\.web\.app\/([0-9]+)(?:$|[?#])/i;
var ENTITY_REGEX = /&([a-z0-9]+|#[0-9]{1,6}|#x[0-9a-fA-F]{1,6});/ig;
var ID_WHITELIST = /^[A-Za-z][-A-Za-z0-9_]*$/;
var PLACEHOLDER_DELIMITERS = ["\u200B", "\u2060", "\u2061", "\u2062", "\u2063", "\u2064"];
var PRIVATE_DELIMITERS_FROM = 57600;
var PRIVATE_DELIMITERS_TO = 63743;

// src/consts/allowed-attributes.const.ts
var ALLOWED_ATTRIBUTES = {
  "a": [
    "href",
    "target",
    "rel",
    "data-permlink",
    "data-tag",
    "data-author",
    "data-href",
    "data-community",
    "data-filter",
    "data-embed-src",
    "data-youtube",
    "data-start-time",
    "data-video-href",
    "data-proposal",
    "data-is-inline",
    "class",
    "title",
    "data-id",
    "id"
  ],
  "img": [
    "src",
    "srcset",
    "sizes",
    "alt",
    "class",
    "loading",
    "fetchpriority",
    "decoding",
    "itemprop"
  ],
  // Responsive image content-negotiation wrapper emitted for web/self-hosted
  // (forApp === false). Without these entries `xss` silently collapses the
  // <picture>/<source> to a bare <img>. `source` attrs are further constrained
  // in sanitize-html (srcset must be a proxy /p/ URL; type must be avif/webp;
  // a type-less <source> is dropped post-pass).
  "picture": [],
  "source": ["type", "srcset", "sizes"],
  "span": ["class", "id", "data-align"],
  "iframe": ["src", "class", "frameborder", "allowfullscreen", "webkitallowfullscreen", "mozallowfullscreen", "sandbox"],
  "video": ["src", "controls", "poster", "preload"],
  "audio": ["src", "controls", "preload"],
  "div": ["class", "id", "data-align"],
  "strong": [],
  "b": [],
  "i": [],
  "strike": [],
  "em": [],
  "code": [],
  "pre": ["dir"],
  "blockquote": ["class", "dir"],
  "sup": [],
  "sub": [],
  "h1": ["dir", "id", "data-align"],
  "h2": ["dir", "id", "data-align"],
  "h3": ["dir", "id", "data-align"],
  "h4": ["dir", "id", "data-align"],
  "h5": ["dir", "id", "data-align"],
  "h6": ["dir", "id", "data-align"],
  "p": ["dir", "id", "data-align"],
  "center": [],
  "ul": ["dir"],
  "ol": ["dir", "start"],
  "li": ["dir", "id"],
  "table": ["dir"],
  "thead": [],
  "tbody": [],
  "tr": [],
  "td": ["dir", "align", "colspan", "rowspan"],
  "th": ["dir", "align", "colspan", "rowspan"],
  "hr": [],
  "br": [],
  "del": [],
  "ins": []
};
var RENDER_HELPER_DATA_ATTRIBUTES = /* @__PURE__ */ new Set([
  "data-author",
  "data-community",
  "data-embed-src",
  "data-filter",
  "data-href",
  "data-is-inline",
  "data-permlink",
  "data-proposal",
  "data-start-time",
  "data-tag",
  "data-video-href",
  "data-youtube"
]);
function stripMarkdownClasses(value) {
  const tokens = value.split(/\s+/).filter(Boolean);
  const kept = tokens.filter((token) => !/markdown-/i.test(token));
  return kept.length === tokens.length ? value : kept.join(" ");
}
var AUTHOR_CLASSES = /* @__PURE__ */ new Set([
  "pull-right",
  "pull-left",
  "text-justify",
  "text-rtl",
  "text-center",
  "text-right",
  "videoWrapper",
  "phishy",
  // A pasted tweet embed's blockquote, centred by the entry stylesheet.
  "twitter-tweet"
]);
var AUTHOR_CLASS_RE = /^ecency-text-color-[0-9a-f]{6}$/;
var MARKDOWN_STAGE_CLASSES = /* @__PURE__ */ new Set([
  "footnote-backref",
  "footnote-item",
  "footnote-ref",
  "footnotes",
  "footnotes-list",
  "footnotes-sep"
]);
var MARKDOWN_STAGE_CLASS_RE = /^(?:ll-[a-z]+|language-[A-Za-z0-9_+#.-]+)$/;
function authorClasses(value) {
  const tokens = value.replace(/[\u0000-\u001f\u007f]/g, " ").split(/\s+/).filter(Boolean);
  const kept = tokens.filter(
    (token) => !/markdown-/i.test(token) && (AUTHOR_CLASSES.has(token) || AUTHOR_CLASS_RE.test(token) || MARKDOWN_STAGE_CLASSES.has(token) || MARKDOWN_STAGE_CLASS_RE.test(token))
  );
  return kept.length === tokens.length && !/[\u0000-\u001f\u007f]/.test(value) ? value : kept.join(" ");
}
var AUTHOR_ID_PREFIX = "user-content-";
function namespacedId(id, scope) {
  return AUTHOR_ID_PREFIX + (scope ? `${fingerprint(scope)}-` : "") + id;
}
function fingerprint(text3) {
  let hash = 2166136261;
  for (let i2 = 0; i2 < text3.length; i2++) {
    hash = Math.imul(hash ^ text3.charCodeAt(i2), 16777619);
  }
  return (hash >>> 0).toString(36);
}
var IFRAME_SANDBOX_GRANTS = /* @__PURE__ */ new Set([
  "allow-scripts",
  "allow-same-origin",
  "allow-popups"
]);

// src/consts/embed-hosts.const.ts
var ALLOWED_EMBED_HOSTS = /* @__PURE__ */ new Set([
  // YouTube
  "www.youtube.com",
  "youtube.com",
  "www.youtube-nocookie.com",
  "youtube-nocookie.com",
  // Vimeo
  "player.vimeo.com",
  // Twitch
  "player.twitch.tv",
  // 3Speak (video + audio)
  "play.3speak.tv",
  "3speak.tv",
  "audio.3speak.tv",
  // Loom
  "www.loom.com",
  // Spotify
  "open.spotify.com",
  // SoundCloud
  "w.soundcloud.com",
  // BitChute
  "www.bitchute.com",
  "bitchute.com",
  // Rumble
  "www.rumble.com",
  "rumble.com",
  // Brighteon
  "www.brighteon.com",
  "brighteon.com",
  // BrandNewTube
  "brandnewtube.com",
  // LBRY / Odysee
  "lbry.tv",
  "odysee.com",
  // Skatehype. (The skatehive IPFS gateway is not an embed host: iframe()
  // turns those sources into a <video>, so no iframe may point at it.)
  "www.skatehype.com",
  "skatehype.com",
  // archive.org
  "archive.org",
  // Truvvl
  "embed.truvvl.com",
  // Aureal
  "aureal-embed.web.app",
  "www.aureal-embed.web.app"
]);
var EMBED_HOST_PATH_PATTERNS = {
  "www.youtube.com": /^\/embed\//,
  "youtube.com": /^\/embed\//,
  "www.youtube-nocookie.com": /^\/embed\//,
  "youtube-nocookie.com": /^\/embed\//,
  "player.vimeo.com": /^\/video\//,
  "player.twitch.tv": /^\/$/,
  // channel/video carried in the query string
  "play.3speak.tv": /^\/(watch|embed)/,
  // embed-podcast is Spotify's older episode/show embed route, still emitted
  // for those (SPOTIFY_EMBED_REGEX) and answered by Spotify.
  "open.spotify.com": /^\/embed(?:-podcast)?\//,
  "www.loom.com": /^\/embed\//,
  "www.bitchute.com": /^\/embed\//,
  "bitchute.com": /^\/embed\//,
  "www.rumble.com": /^\/embed\//,
  "rumble.com": /^\/embed\//,
  "www.brighteon.com": /^\/embed\//,
  "brighteon.com": /^\/embed\//,
  // Odysee's embed route is /$/embed/<claim path>. Both the literal `$` and its
  // percent-encoded spelling occur in the wild: the renderer emits the literal
  // form, while Odysee's own share dialog hands out fully-encoded URLs, and
  // `URL.pathname` does not decode either. ODYSEE_REGEX accepts both for the
  // same reason.
  "odysee.com": /^\/(?:\$|%24)\/embed\//,
  // The rest mirror the iframe.method.ts provider patterns (#1919), so the
  // sanitizer holds an untransformed iframe to the same shapes iframe() does.
  "lbry.tv": /^\/(?:\$|%24)\/embed\//,
  "3speak.tv": /^\/(watch|embed)$/,
  "audio.3speak.tv": /^\/play$/,
  "w.soundcloud.com": /^\/player\/$/,
  "archive.org": /^\/embed\/[^/]+$/,
  "brandnewtube.com": /^\/embed\/[a-z0-9]+$/i,
  "www.skatehype.com": /^\/ifplay\.php$/,
  "skatehype.com": /^\/ifplay\.php$/,
  "embed.truvvl.com": /^\/@[\w.\d-]+\//,
  "aureal-embed.web.app": /^\/\d+$/,
  "www.aureal-embed.web.app": /^\/\d+$/
};
var isTrimmable = (code2) => code2 >= 1 && code2 <= 32;
function trimC0AndSpace(value) {
  let start = 0;
  let end = value.length;
  while (start < end && isTrimmable(value.charCodeAt(start))) start++;
  while (end > start && isTrimmable(value.charCodeAt(end - 1))) end--;
  return value.slice(start, end);
}
function isAllowedEmbedSrc(value) {
  if (!value) return false;
  const trimmed = trimC0AndSpace(value);
  if (!/^https:\/\//i.test(trimmed) || trimmed.includes("\0")) return false;
  let url;
  try {
    url = new URL(trimmed);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  if (!ALLOWED_EMBED_HOSTS.has(host)) return false;
  const pathPattern = EMBED_HOST_PATH_PATTERNS[host];
  return !pathPattern || pathPattern.test(url.pathname);
}
function canonicalEmbedSrc(src) {
  let s = src.trim().replace(/^(?:https?:)?\/\//i, "https://").replace(/^https:\/\/(?:m\.)?youtube\.com\//i, "https://www.youtube.com/").replace(/^https:\/\/(?:play\.)?3speak\.[a-z]+\//i, "https://play.3speak.tv/");
  if (/^https:\/\/www\.youtube\.com\//i.test(s)) {
    s = s.replace(/^(https:\/\/www\.youtube\.com)\/embed\//i, "$1/embed/");
    const shortId = s.match(/^https:\/\/www\.youtube\.com\/shorts\/([A-Za-z0-9_-]{11})\/?(?=[?#]|$)/i);
    if (shortId) s = `https://www.youtube.com/embed/${shortId[1]}`;
  }
  const bitchute = s.match(BITCHUTE_REGEX);
  if (bitchute) s = `https://www.bitchute.com/embed/${bitchute[1]}/`;
  const brighteon = s.match(BRIGHTEON_REGEX);
  if (brighteon) s = `https://www.brighteon.com/embed/${brighteon[2]}`;
  return s;
}
var MAX_CHARS_AGAIN = 5e6;
function createParser(maxCharsAgain) {
  let left = 0;
  const parser = new xmldom.DOMParser({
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

// src/methods/get-inner-html.method.ts
function getSerializedInnerHTML(node) {
  const serializer = new xmldom.XMLSerializer();
  if (node.childNodes[0]) {
    return serializer.serializeToString(node.childNodes[0]);
  }
  return "";
}

// src/methods/remove-child-nodes.method.ts
function removeChildNodes(node) {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}
var proxyBase = "https://i.ecency.com";
var urlHashCache = new lruCache.LRUCache({ max: 500 });
var BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58Encode(bytes) {
  if (bytes.length === 0) return "";
  const digits = [0];
  for (let i2 = 0; i2 < bytes.length; i2++) {
    let carry = bytes[i2];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = carry / 58 | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = carry / 58 | 0;
    }
  }
  let out = "";
  for (let k = 0; k < bytes.length && bytes[k] === 0; k++) out += BASE58_ALPHABET[0];
  for (let q = digits.length - 1; q >= 0; q--) out += BASE58_ALPHABET[digits[q]];
  return out;
}
function utf8Bytes(url) {
  if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(url);
  return Uint8Array.from(Buffer.from(url, "utf8"));
}
function getUrlHash(url) {
  const cached = urlHashCache.get(url);
  if (cached) return cached;
  const hash = base58Encode(utf8Bytes(url));
  urlHashCache.set(url, hash);
  return hash;
}
function setProxyBase(p2) {
  proxyBase = p2;
}
function getProxyBase() {
  return proxyBase;
}
var PROXY_P_PREFIXES = () => [`${proxyBase}/p/`, "https://images.ecency.com/p/"];
function extractPHash(url) {
  const prefix = PROXY_P_PREFIXES().find((p2) => url.startsWith(p2));
  if (prefix) {
    const [hash] = url.slice(prefix.length).split("?");
    return hash.replace(/\.(webp|png)$/, "");
  }
  return null;
}
function isValidUrl(url) {
  try {
    return Boolean(new URL(url));
  } catch (e) {
    return false;
  }
}
var MAX_PROXIED_URL_LENGTH = 2048;
var LEGACY_SIZED_PROXY_RE = /^https:\/\/(?:images\.hive\.blog|steemitimages\.com)\/\d+x\d+\/(.+)$/;
function isLegacySizedProxyUrl(url) {
  if (!url || typeof url !== "string") return false;
  return LEGACY_SIZED_PROXY_RE.test(url);
}
function extractLegacySizedSource(url) {
  const m = LEGACY_SIZED_PROXY_RE.exec(url);
  if (!m) return null;
  const rest = m[1];
  const hashIndex = rest.indexOf("#");
  const addressable = hashIndex >= 0 ? rest.slice(0, hashIndex) : rest;
  const qIndex = addressable.indexOf("?");
  const path = qIndex >= 0 ? addressable.slice(0, qIndex) : addressable;
  const query = qIndex >= 0 ? addressable.slice(qIndex + 1) : "";
  let end = path.length;
  while (end > 0 && path.charCodeAt(end - 1) === 47) {
    end--;
  }
  try {
    const inner = new URL(path.slice(0, end));
    if (query) {
      for (const [key, value] of new URLSearchParams(query)) {
        inner.searchParams.append(key, value);
      }
    }
    return inner.toString();
  } catch {
    return null;
  }
}
function isLegacyForeignProxyUrl(url) {
  return url.indexOf("https://images.hive.blog/") === 0 && url.indexOf("https://images.hive.blog/D") !== 0 || url.indexOf("https://steemitimages.com/") === 0 && url.indexOf("https://steemitimages.com/D") !== 0;
}
function getLatestUrl(str) {
  const [last] = [...str.replace(/https?:\/\//g, "\n$&").trim().split("\n")].reverse();
  return last;
}
function proxifyForFormat(url, width = 0, height = 0, format = "match", opts = {}) {
  if (!url || typeof url !== "string" || !isValidUrl(url)) {
    return "";
  }
  if (url.length > MAX_PROXIED_URL_LENGTH) {
    return "";
  }
  const routeThroughProxy = width > 0 || height > 0 || !!opts.blur || !!opts.forceProxy;
  if (isLegacyForeignProxyUrl(url) && !(isLegacySizedProxyUrl(url) && routeThroughProxy)) {
    return url.replace("https://images.hive.blog", proxyBase).replace("https://steemitimages.com", proxyBase).replace(/[\u0000-\u0020\u007f]/g, (c) => encodeURIComponent(c));
  }
  if (url.indexOf("https://images.ecency.com/") === 0 && !routeThroughProxy) {
    return url.replace("https://images.ecency.com", proxyBase);
  }
  const realUrl = extractLegacySizedSource(url) ?? getLatestUrl(url);
  const pHash = extractPHash(realUrl);
  const options = {
    format,
    mode: "fit"
  };
  if (width > 0) {
    options.width = width;
  }
  if (height > 0) {
    options.height = height;
  }
  if (opts.blur) {
    options.blur = 1;
  }
  const qs = querystring__default.default.stringify(options);
  if (pHash) {
    return `${proxyBase}/p/${pHash}?${qs}`;
  }
  const b58url = getUrlHash(realUrl.toString());
  return `${proxyBase}/p/${b58url}?${qs}`;
}
function proxifyImageSrc(url, width = 0, height = 0, _format = "match", opts = {}) {
  return proxifyForFormat(url, width, height, "match", opts);
}
var SRCSET_WIDTHS = [320, 600, 800, 1024, 1280];
function buildSrcSet(url) {
  return buildSrcSetForFormat(url, "match");
}
function buildSrcSetForFormat(url, format = "match") {
  if (!url || typeof url !== "string") return "";
  const proxyPrefix = `${proxyBase}/p/`;
  let result;
  if (url.startsWith(proxyPrefix)) {
    const rest = url.slice(proxyPrefix.length);
    const q = rest.indexOf("?");
    const phash = extractPHash(url) || (q >= 0 ? rest.slice(0, q) : rest);
    result = SRCSET_WIDTHS.map((w) => `${proxyBase}/p/${phash}?format=${format}&mode=fit&width=${w} ${w}w`).join(", ");
  } else {
    result = SRCSET_WIDTHS.map((w) => {
      const proxied = proxifyForFormat(url, w, 0, format);
      return proxied ? `${proxied} ${w}w` : "";
    }).filter(Boolean).join(", ");
  }
  if (format !== "match" && result && !result.split(",").every((c) => c.includes(`format=${format}`))) {
    return "";
  }
  return result;
}
var STATIC_RASTER_PATH_EXT = /\.(?:jpe?g|png|webp)$/i;
var SIZED_PROXY_PATH = /^\/\d+x\d+\//;
function isPictureEligibleRawUrl(rawUrl) {
  return isPictureEligible(rawUrl, true);
}
function isPictureEligible(rawUrl, mayUnwrapLegacy) {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  let u;
  try {
    u = new URL(rawUrl);
  } catch {
    return false;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return false;
  if (mayUnwrapLegacy && isLegacySizedProxyUrl(rawUrl)) {
    const nested = extractLegacySizedSource(rawUrl);
    return nested !== null && isPictureEligible(nested, false);
  }
  const host = `${u.protocol}//${u.host}`;
  const isProxyHost = host === proxyBase || host === "https://images.ecency.com";
  if (isProxyHost && (u.pathname.startsWith("/p/") || u.pathname.startsWith("/u/") || SIZED_PROXY_PATH.test(u.pathname))) {
    return false;
  }
  return STATIC_RASTER_PATH_EXT.test(u.pathname);
}
function buildPictureSources(rawUrl) {
  if (!isPictureEligibleRawUrl(rawUrl)) return null;
  const avif = buildSrcSetForFormat(rawUrl, "match");
  const webp = buildSrcSetForFormat(rawUrl, "webp");
  if (!avif || !webp) return null;
  return { avif, webp };
}

// src/methods/render-boundary.method.ts
var RENDER_NONCE_ATTRIBUTE = "data-rh";
var VALID_ELEMENT_NAME = /^[A-Za-z][A-Za-z0-9:_.-]*$/;
var VALID_ATTRIBUTE_NAME = /^[A-Za-z0-9_:.-]+$/;
var STRICT_STAMPED_TAG = /^<[A-Za-z][A-Za-z0-9:_.-]*(?:\s+[A-Za-z0-9_:.-]+="[^"]*")*\s*\/?>$/;
function isStrictTag(rawTag) {
  return STRICT_STAMPED_TAG.test(rawTag);
}
var WRAPPER_ELEMENTS = /* @__PURE__ */ new Set(["html", "head", "body"]);
function isHiddenElement(node) {
  const name = node.nodeName;
  if (!VALID_ELEMENT_NAME.test(name)) return true;
  const local = name.toLowerCase().replace(/^.*:/, "");
  return local === "script" || local === "style";
}
function createRenderNonce() {
  const cryptoApi = typeof globalThis !== "undefined" ? globalThis.crypto : void 0;
  const words = new Uint32Array(4);
  if (cryptoApi && typeof cryptoApi.getRandomValues === "function") {
    cryptoApi.getRandomValues(words);
  } else {
    for (let i2 = 0; i2 < words.length; i2++) words[i2] = Math.floor(Math.random() * 4294967296);
  }
  return `rh${Array.from(words, (w) => w.toString(36)).join("")}`;
}
var DROPPED = "<!---->";
function xmldomNodeFilter(nonce) {
  return renderNodeFilter(nonce);
}
function renderNodeFilter(nonce) {
  return (node) => {
    switch (node.nodeType) {
      case 1: {
        if (isHiddenElement(node)) return DROPPED;
        const el = node;
        for (const attr2 of Array.from(el.attributes)) {
          if (!VALID_ATTRIBUTE_NAME.test(attr2.name)) el.removeAttributeNode(attr2);
        }
        if (!WRAPPER_ELEMENTS.has(node.nodeName.toLowerCase())) {
          node.setAttribute(RENDER_NONCE_ATTRIBUTE, nonce);
        }
        return node;
      }
      case 4:
        return escapeText(node.nodeValue || "");
      case 7:
      // processing instruction
      case 8:
      // comment
      case 10:
        return DROPPED;
      default:
        return node;
    }
  };
}

// src/methods/image-dimensions.ts
var MAX_IMAGE_DIMENSION_PX = 8192;
var MAX_IMAGE_DIMENSION_RATIO = 40;
function parsePixelDimension(value) {
  if (value == null) return null;
  const trimmed = value.trim();
  if (!/^\d{1,4}$/.test(trimmed)) return null;
  const n = Number(trimmed);
  if (n < 1 || n > MAX_IMAGE_DIMENSION_PX) return null;
  return n;
}
function authorPixelSize(width, height) {
  const w = parsePixelDimension(width);
  const h = parsePixelDimension(height);
  if (w == null || h == null) return null;
  const larger = Math.max(w, h);
  const smaller = Math.min(w, h);
  if (larger / smaller > MAX_IMAGE_DIMENSION_RATIO) return null;
  return { width: String(w), height: String(h) };
}

// src/regex-matches.ts
function* regexMatches(text3, re) {
  const copy = new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`);
  const unicode = copy.unicode || copy.flags.includes("v");
  let match;
  while ((match = copy.exec(text3)) !== null) {
    if (match[0] === "") {
      const code2 = text3.charCodeAt(copy.lastIndex);
      const next = text3.charCodeAt(copy.lastIndex + 1);
      const pair = unicode && code2 >= 55296 && code2 <= 56319 && next >= 56320 && next <= 57343;
      copy.lastIndex += pair ? 2 : 1;
    }
    yield match;
  }
}

// src/methods/sanitize-html.method.ts
var EMBED_SRC_DATA_ATTRS = /* @__PURE__ */ new Set(["data-embed-src", "data-video-href"]);
var isSafeNavValue = (value) => {
  const trimmed = value.trim().replace(/[\t\n\r\f\v\0]/g, "").toLowerCase();
  if (!trimmed) return false;
  const isSafeScheme = /^(https?|mailto|hive|tel|web\+[a-z0-9.+-]+):/i.test(trimmed);
  const isRelative = /^(\/\/|\/[^/]?|#|\?|[a-z0-9._\-]+(\/|$))/i.test(trimmed);
  return isSafeScheme || isRelative;
};
var ASCII_WS = /[\t\n\f\r ]+/;
var srcsetCandidates = (srcset) => srcset.split(",").map((candidate) => candidate.split(ASCII_WS).filter(Boolean)).filter((parts) => parts.length > 0);
var isWellFormedSrcset = (srcset) => srcsetCandidates(srcset).every(
  (parts) => parts.length === 1 || parts.length === 2 && /^(?:\d+(?:\.\d+)?|\.\d+)[wx]$/i.test(parts[1])
);
var isProxyPSrcset = (srcset) => {
  const base = trimTrailingSlash(getProxyBase());
  const candidates = srcsetCandidates(srcset).map((parts) => parts[0]);
  return candidates.length > 0 && candidates.every((url) => url.startsWith(`${base}/p/`));
};
var escapeAttr = (value) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
var hasQuotedAttr = (attrs, wanted) => {
  for (const m of regexMatches(attrs, /\s([^\s"'>\/=]+)="[^"]*"/g)) {
    if (m[1].toLowerCase() === wanted) return true;
  }
  return false;
};
var IFRAME_TAG = /<iframe\b((?:[^>"']|"[^"]*"|'[^']*')*)>|<\/iframe\s*>/gi;
var IFRAME_START = /<iframe\b/gi;
var IFRAME_CLOSE = /<\/iframe\s*>/gi;
var ANY_TAG = /<(\/?)iframe\b(?:[^>"']|"[^"]*"|'[^']*')*>|<[a-zA-Z!/]/gi;
function wholeIframeElements(html) {
  const whole = /* @__PURE__ */ new Map();
  const stack = [];
  let others = 0;
  ANY_TAG.lastIndex = 0;
  let m;
  while ((m = ANY_TAG.exec(html)) !== null) {
    if (!/^<\/?iframe/i.test(m[0])) {
      others++;
      continue;
    }
    if (m[1] !== "/") {
      stack.push({ start: m.index, others });
    } else {
      const open = stack.pop();
      if (open && open.others === others) whole.set(open.start, ANY_TAG.lastIndex);
    }
  }
  return whole;
}
function dropRefusedIframes(html) {
  const whole = wholeIframeElements(html);
  const find = (re, from) => {
    re.lastIndex = from;
    const m = re.exec(html);
    return m ? [m.index, re.lastIndex] : [-1, 0];
  };
  let out = "";
  let last = 0;
  let kept = 0;
  let inner = 0;
  let surplus = 0;
  let close = [-2, 0];
  let next = [-2, 0];
  IFRAME_TAG.lastIndex = 0;
  let tag;
  while ((tag = IFRAME_TAG.exec(html)) !== null) {
    if (kept > 0 && tag[1] !== void 0) {
      if (hasQuotedAttr(tag[1], "src")) inner++;
      continue;
    }
    if (tag[1] === void 0) {
      if (kept > 0) {
        kept = 0;
        surplus += inner;
        inner = 0;
        continue;
      }
      if (surplus > 0) {
        surplus--;
        continue;
      }
      out += html.slice(last, tag.index);
      last = IFRAME_TAG.lastIndex;
      continue;
    }
    if (hasQuotedAttr(tag[1], "src")) {
      kept = 1;
      continue;
    }
    out += html.slice(last, tag.index);
    last = IFRAME_TAG.lastIndex;
    const element = whole.get(tag.index);
    if (element !== void 0) {
      last = element;
      IFRAME_TAG.lastIndex = last;
      continue;
    }
    if (close[0] !== -1 && close[0] < last) close = find(IFRAME_CLOSE, last);
    if (close[0] === -1) continue;
    if (next[0] !== -1 && next[0] < last) next = find(IFRAME_START, last);
    if (next[0] !== -1 && next[0] < close[0]) continue;
    const content = html.slice(last, close[0]);
    if (content.includes("<")) out += content;
    last = close[1];
    IFRAME_TAG.lastIndex = last;
  }
  return out + html.slice(last);
}
var isUrlAttribute = (tag, name) => name === "src" && tag !== "a" || name === "srcset" || name === "poster" || name === "data-href" || EMBED_SRC_DATA_ATTRS.has(name);
var RENDER_HELPER_RELS = /* @__PURE__ */ new Set(["nofollow ugc noopener", "noopener"]);
var xssSafeAttrValue = xss__default.default.safeAttrValue;
var HREF_SCHEMES = /* @__PURE__ */ new Set(["http", "https", "mailto", "tel", "hive", "steem", "esteem", "ecency"]);
var isHrefScheme = (scheme) => {
  const lower = scheme.toLowerCase();
  return HREF_SCHEMES.has(lower) || /^web\+[a-z0-9.+-]+$/.test(lower);
};
var isTextBlock = (tag) => /^(?:p|h[1-6])$/.test(tag);
var LIST_AND_TABLE_VALUES = {
  start: /^\d{1,9}$/,
  colspan: /^(?:[2-9]|[1-9]\d|100)$/,
  rowspan: /^(?:[2-9]|[1-9]\d|100)$/,
  dir: /^(?:ltr|rtl|auto)$/
};
function cellAlignment(name, value) {
  if (name === "align") return /^(?:left|center|right)$/.exec(value)?.[0];
  if (name === "style") return /(?:^|;)\s*text-align\s*:\s*(left|center|right)\s*(?:;|$)/.exec(value)?.[1];
  return void 0;
}
var QUOTED_ATTR = /\s([^\s"'>\/=]+)="([^"]*)"/g;
function enforceImageDimensionPair(html) {
  return html.replace(/<img\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi, (tag) => {
    QUOTED_ATTR.lastIndex = 0;
    const attrs = [];
    let match;
    while (match = QUOTED_ATTR.exec(tag)) {
      attrs.push({ name: match[1].toLowerCase(), value: decodeAttributeEntities(match[2]) });
    }
    const width = attrs.find((attr2) => attr2.name === "width")?.value;
    const height = attrs.find((attr2) => attr2.name === "height")?.value;
    const src = (attrs.find((attr2) => attr2.name === "src")?.value ?? "").trim();
    if (src && authorPixelSize(width, height)) return tag;
    QUOTED_ATTR.lastIndex = 0;
    return tag.replace(
      QUOTED_ATTR,
      (full, name) => name.toLowerCase() === "width" || name.toLowerCase() === "height" ? "" : full
    );
  });
}
var OWN_MEDIA_BASES = ["https://ipfs.skatehive.app/", "https://cdn.liketu.com/"];
function holdThirdPartyMedia(html, proxyBase2) {
  return html.replace(/<(video|audio)\b((?:[^>"]|"[^"]*")*)>/gi, (tag, name, attributes) => {
    const src = / src="([^"]*)"/i.exec(attributes);
    if (!src) return tag;
    const url = decodeAttributeEntities(src[1]);
    if ([proxyBase2, ...OWN_MEDIA_BASES].some((base) => url.startsWith(base))) return tag;
    const kept = attributes.replace(
      / ([a-z-]+)(?:="[^"]*")?/gi,
      (attribute2, key) => /^(?:preload|controls)$/i.test(key) ? "" : attribute2
    );
    return `<${name}${kept} preload="none" controls="controls">`;
  });
}
var MAX_WORDS_IN_TAG = 2 * MAX_ATTRIBUTES;
function shortenedTag(tag) {
  if (tag.length < 2 * MAX_WORDS_IN_TAG) return null;
  let words = 0;
  for (const part of regexMatches(tag, /=\s*(?:"[^"]*"|'[^']*')|\s+/g)) {
    if (part[0][0] !== "=" && ++words > MAX_WORDS_IN_TAG) return `${tag.slice(0, part.index)}>`;
  }
  return null;
}
function sanitizeHtml(html, options) {
  const preserveImageDimensions = !!options?.preserveImageDimensions;
  const untransformed = !!options?.untransformed;
  const beforeTransform = !!options?.beforeTransform;
  const renderNonce = options?.renderNonce;
  const idScope = options?.idScope;
  const enforce = untransformed || !!renderNonce;
  const proxyBase2 = `${trimTrailingSlash(getProxyBase())}/`;
  const whiteList = preserveImageDimensions ? {
    ...ALLOWED_ATTRIBUTES,
    img: [...ALLOWED_ATTRIBUTES.img ?? [], "width", "height"]
  } : ALLOWED_ATTRIBUTES;
  let trusted = false;
  let aligned = false;
  const declaredIds = /* @__PURE__ */ new Set();
  const declaredFragment = (fragment) => {
    let candidates = [fragment];
    try {
      candidates = [fragment, decodeURIComponent(fragment)];
    } catch {
    }
    return candidates.find((id) => declaredIds.has(id) && ID_WHITELIST.test(id)) ?? null;
  };
  for (const m of regexMatches(html, /\sid\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) {
    declaredIds.add(decodeAttributeEntities((m[1] ?? m[2] ?? m[3] ?? "").trim()));
  }
  const xssOptions = {
    whiteList,
    onTag: (tag, rawTag, { isWhite, isClosing }) => {
      const stamped = !!renderNonce && rawTag.indexOf(renderNonce) !== -1;
      const shortened = isWhite && !isClosing ? shortenedTag(rawTag) : null;
      if (shortened !== null) {
        return xss__default.default(stamped ? `<${tag}>` : shortened, xssOptions);
      }
      trusted = stamped && isStrictTag(rawTag);
      aligned = false;
      return void 0;
    },
    stripIgnoreTag: true,
    stripIgnoreTagBody: ["style"],
    css: false,
    // block style attrs entirely for safety
    onTagAttr: (tag, name, value, isWhiteAttr) => {
      const decoded = decodeAttributeEntities(value.trim());
      const decodedLower = decoded.toLowerCase();
      if (name.startsWith("on")) return "";
      if ((tag === "td" || tag === "th") && (name === "align" || name === "style")) {
        const side = aligned ? void 0 : cellAlignment(name, decodedLower);
        aligned = aligned || !!side;
        return side ? `align="${side}"` : "";
      }
      if (isWhiteAttr && !isTextBlock(tag) && LIST_AND_TABLE_VALUES[name]?.test(decodedLower) === false) return "";
      let hrefSchemeAllowed = false;
      if (name === "href") {
        const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(
          decoded.replace(/^[\s\u0000-\u0020\ufffd]+/, "").replace(/[\t\n\r]/g, "")
        );
        if (scheme && !isHrefScheme(scheme[1])) return isWhiteAttr ? "href" : "";
        hrefSchemeAllowed = !!scheme && /^(?:tel|mailto|web\+[a-z0-9.+-]+)$/i.test(scheme[1]);
      }
      if (tag === "img" && name === "src" && !/^https?:\/\//.test(decodedLower)) return "";
      if ((tag === "img" || tag === "source") && name === "srcset" && !beforeTransform && !isWellFormedSrcset(decoded)) return "";
      if (tag === "img" && name === "srcset") {
        const candidates = srcsetCandidates(decoded).map((parts) => parts[0]);
        if (candidates.some((url) => !/^https?:\/\//i.test(url))) return "";
      }
      if (tag === "source" && name === "srcset" && !isProxyPSrcset(decoded)) return "";
      if (beforeTransform && tag === "source" && (name === "src" || name === "type")) return `${name}="${escapeAttr(decoded)}"`;
      if (tag === "source" && name === "type" && decodedLower !== "image/avif" && decodedLower !== "image/webp") return "";
      if ((tag === "video" || tag === "audio") && ["src", "poster"].includes(name) && !/^https?:\/\//.test(decodedLower)) return "";
      if (tag === "audio" && name === "preload" && decodedLower !== "metadata" && decodedLower !== "none") return "";
      if (tag === "video" && name === "preload" && decodedLower !== "none") return "";
      if (tag === "img" && ["dynsrc", "lowsrc"].includes(name)) return "";
      if (tag === "img" && (name === "width" || name === "height")) {
        if (!preserveImageDimensions || parsePixelDimension(decoded) == null) return "";
      }
      if (tag === "span" && name === "class" && decoded.toLowerCase().trim() === "wr") return "";
      if (isWhiteAttr && name === "class" && !trusted) {
        const kept = authorClasses(decoded);
        return kept ? `class="${escapeAttr(kept)}"` : "";
      }
      if (!beforeTransform && (tag === "iframe" && name === "src" || EMBED_SRC_DATA_ATTRS.has(name)) && /[\t\n\r]/.test(decoded)) return "";
      if (tag === "iframe" && name === "src" && !beforeTransform && !isAllowedEmbedSrc(decoded)) {
        const canonical = canonicalEmbedSrc(decoded);
        return isAllowedEmbedSrc(canonical) ? `src="${escapeAttr(canonical)}"` : "";
      }
      if (tag === "iframe" && name === "sandbox") {
        const tokens = decodedLower.split(/\s+/).filter(Boolean);
        const kept = tokens.filter((token) => IFRAME_SANDBOX_GRANTS.has(token));
        if (kept.length !== tokens.length) return `sandbox="${kept.join(" ")}"`;
      }
      if (enforce) {
        if (tag === "img" && name === "src" && !decoded.startsWith(proxyBase2)) {
          const proxied = proxifyImageSrc(decoded, 0, 0, "match", { forceProxy: true });
          return proxied ? `src="${escapeAttr(proxied)}"` : "";
        }
        if (tag === "img" && name === "srcset" && srcsetCandidates(decoded).some((parts) => !parts[0].startsWith(proxyBase2))) return "";
        if (tag === "video" && name === "poster" && !decoded.startsWith(proxyBase2)) {
          const proxied = /^https?:\/\//i.test(decoded) ? proxifyImageSrc(decoded, 0, 0, "match", { forceProxy: true }) : "";
          return proxied ? `poster="${escapeAttr(proxied)}"` : "";
        }
      }
      if (enforce) {
        if (isWhiteAttr && name === "class" && /[&\u0000-\u001f\u007f]/.test(value)) {
          const kept = decoded.replace(/[\u0000-\u001f\u007f]/g, " ").split(/\s+/).filter((token) => token && !/markdown/i.test(token)).join(" ");
          return kept ? `class="${escapeAttr(kept)}"` : "";
        }
        if (tag === "a" && name === "rel" && !RENDER_HELPER_RELS.has(decodedLower.replace(/\s+/g, " "))) return "";
        if (tag === "a" && name === "target" && decodedLower !== "_blank") return "";
      }
      if (enforce && !trusted) {
        if (tag === "a" && (name === "target" || name === "rel")) return "";
        const navigable = tag === "a" && name === "href" ? decoded.replace(/^[\u0000- �]+/, "").replace(/[\t\n\r]/g, "").replace(/\\/g, "/") : "";
        if (navigable && /^(?:https?:)?\/\//i.test(navigable)) {
          return `href="${escapeAttr(navigable)}" rel="nofollow ugc noopener"`;
        }
        if (RENDER_HELPER_DATA_ATTRIBUTES.has(name)) return "";
        if (isWhiteAttr && name === "class") {
          const kept = stripMarkdownClasses(decoded);
          if (kept !== decoded) return kept ? `class="${escapeAttr(kept)}"` : "";
        }
      }
      if (EMBED_SRC_DATA_ATTRS.has(name) && !isAllowedEmbedSrc(decoded)) return "";
      if (name === "data-href" && !isSafeNavValue(decoded)) return "";
      if (name === "id") {
        if (!ID_WHITELIST.test(decoded)) return "";
        if (isWhiteAttr && !beforeTransform && !untransformed) return `id="${escapeAttr(namespacedId(decoded, idScope))}"`;
      }
      if (isWhiteAttr && !beforeTransform && !untransformed && tag === "a" && (name === "href" || name === "data-href") && decoded.startsWith("#")) {
        const target = declaredFragment(decoded.slice(1));
        if (target !== null) return `${name}="#${escapeAttr(namespacedId(target, idScope))}"`;
      }
      if (isWhiteAttr && name === "href") {
        const href = decoded.replace(/^https?:/i, (scheme) => scheme.toLowerCase());
        return hrefSchemeAllowed || xssSafeAttrValue(tag, name, href, void 0) ? `href="${escapeAttr(href)}"` : "href";
      }
      if (!beforeTransform && isWhiteAttr && isUrlAttribute(tag, name)) {
        return `${name}="${escapeAttr(decoded)}"`;
      }
      return void 0;
    }
  };
  const cleaned = xss__default.default(html, xssOptions);
  const withoutBareSource = cleaned.replace(
    /<source\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi,
    (t) => /\btype\s*=\s*["'](?:image\/avif|image\/webp)["']/i.test(t) || beforeTransform && / src="/.test(t) ? t : ""
  );
  let withoutBareIframe = withoutBareSource;
  if (!beforeTransform) {
    let previous;
    do {
      previous = withoutBareIframe;
      withoutBareIframe = dropRefusedIframes(withoutBareIframe);
    } while (withoutBareIframe !== previous);
  }
  const withHeldMedia = enforce ? holdThirdPartyMedia(withoutBareIframe, proxyBase2) : withoutBareIframe;
  return preserveImageDimensions ? enforceImageDimensionPair(withHeldMedia) : withHeldMedia;
}

// src/methods/internal-thumbnail.ts
var internalThumbnails = /* @__PURE__ */ new WeakSet();
function markInternalThumbnail(el) {
  internalThumbnails.add(el);
}
function isInternalThumbnail(el) {
  return internalThumbnails.has(el);
}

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
  const version2 = doc._inc;
  doc._inc = 0;
  try {
    parent.insertBefore(replacement, node);
    parent.removeChild(node);
  } finally {
    doc._inc = version2 + 2;
  }
  behind.add(parent);
}
function finishLongList(parent) {
  if (!behind.delete(parent) || !parent.ownerDocument) return;
  const last = parent.appendChild(parent.ownerDocument.createTextNode(""));
  parent.removeChild(last);
}

// src/methods/img.method.ts
var IMAGE_SIZES = "(max-width: 768px) 100vw, 700px";
function wrapInPicture(el, rawUrl) {
  const parent = el.parentNode;
  if (!parent) return;
  if (parent.nodeName && parent.nodeName.toLowerCase() === "picture") return;
  const sources = buildPictureSources(rawUrl);
  if (!sources) return;
  const doc = el.ownerDocument;
  if (!doc) return;
  const sizes = el.getAttribute("sizes") || IMAGE_SIZES;
  const picture = doc.createElement("picture");
  const avif = doc.createElement("source");
  avif.setAttribute("type", "image/avif");
  avif.setAttribute("srcset", sources.avif);
  avif.setAttribute("sizes", sizes);
  const webp = doc.createElement("source");
  webp.setAttribute("type", "image/webp");
  webp.setAttribute("srcset", sources.webp);
  webp.setAttribute("sizes", sizes);
  replaceInLongList(el, picture);
  picture.appendChild(avif);
  picture.appendChild(webp);
  picture.appendChild(el);
}
function img(el, state, forApp = true, renderOptions) {
  const src = el.getAttribute("src") || "";
  const decodedSrc = decodeDomImageSrc(src);
  const reserved = renderOptions?.preserveImageDimensions ? authorPixelSize(el.getAttribute("width"), el.getAttribute("height")) : null;
  ["onerror", "dynsrc", "lowsrc", "width", "height"].forEach((attr2) => el.removeAttribute(attr2));
  const isInvalid = !src || decodedSrc.startsWith("javascript") || decodedSrc.startsWith("vbscript") || decodedSrc === "x";
  if (isInvalid) {
    el.removeAttribute("src");
    el.removeAttribute("srcset");
    el.removeAttribute("sizes");
    return;
  }
  const isRelative = !/^https?:\/\//i.test(decodedSrc) && !decodedSrc.startsWith("/");
  if (isRelative) {
    el.removeAttribute("src");
    el.removeAttribute("srcset");
    el.removeAttribute("sizes");
    return;
  }
  if (reserved) {
    el.setAttribute("width", reserved.width);
    el.setAttribute("height", reserved.height);
  }
  el.setAttribute("itemprop", "image");
  const avatarRoute = new RegExp(`^${trimTrailingSlash(getProxyBase()).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/u/[^/]+/avatar(?:/[a-z]+)?$`);
  const classTokens = (el.getAttribute("class") || "").split(/\s+/);
  const isAvatar = avatarRoute.test(decodedSrc) || classTokens.includes("er-author-link-image");
  const isSecondary = isAvatar || isInternalThumbnail(el) && el.getAttribute("loading") === "lazy";
  if (isSecondary) {
    el.setAttribute("loading", "lazy");
    el.setAttribute("decoding", "async");
  }
  const imageIndex = !state || isSecondary ? 3 : state.imageCount ?? (state.firstImageFound ? 1 : 0);
  if (state && !isSecondary) {
    state.imageCount = imageIndex + 1;
    state.firstImageFound = true;
  }
  if (isSecondary) ; else if (imageIndex === 0) {
    el.setAttribute("loading", "eager");
    el.setAttribute("fetchpriority", "high");
  } else if (imageIndex === 1) {
    el.setAttribute("loading", "eager");
    el.setAttribute("decoding", "async");
  } else {
    el.setAttribute("loading", "lazy");
    el.setAttribute("decoding", "async");
  }
  if (isAvatar || imageIndex !== 0) {
    el.removeAttribute("fetchpriority");
  }
  const shouldReplace = !isInternalThumbnail(el);
  const base = trimTrailingSlash(getProxyBase());
  if (shouldReplace) {
    const sources = bodyImageSources(src);
    if (sources) {
      if (sources.src !== src) el.setAttribute("src", sources.src);
      if (sources.srcSet) {
        el.setAttribute("srcset", sources.srcSet);
        el.setAttribute("sizes", IMAGE_SIZES);
      }
      if (!forApp && !sources.kept) {
        wrapInPicture(el, decodedSrc);
      }
    } else if (/^https?:\/\//i.test(decodedSrc)) {
      el.removeAttribute("src");
      el.removeAttribute("srcset");
      el.removeAttribute("sizes");
    }
  }
  const srcset = shouldReplace ? el.getAttribute("srcset") : null;
  if (srcset && srcset.split(",").some((c) => !c.trim().startsWith(`${base}/`))) {
    el.removeAttribute("srcset");
    el.removeAttribute("sizes");
  }
}
function bodyImageSources(src) {
  const base = trimTrailingSlash(getProxyBase());
  const written = src.trim();
  const kept = written.startsWith(`${base}/p/`) || written.startsWith(`${base}/u/`) || new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/\\d+x\\d+/`).test(written);
  if (kept) return { src: written, srcSet: written.startsWith(`${base}/p/`) ? buildSrcSet(written) : "", kept };
  const decoded = decodeDomImageSrc(src);
  const proxified = proxifyImageSrc(decoded, 0, 0, "match", { forceProxy: true });
  if (!proxified) return null;
  return { src: proxified, srcSet: buildSrcSet(proxified.startsWith(`${base}/p/`) ? proxified : decoded), kept };
}
var quoteAttr = (value) => value.replace(/&(?=#?\w+;)/g, "&amp;").replace(/"/g, "&quot;");
function createImageHTML(src, isLCP, forApp = true) {
  const decoded = decodeDomImageSrc(src);
  const sources = bodyImageSources(src);
  if (!sources) return "";
  const proxified = sources.src;
  const srcset = sources.srcSet;
  const loading = isLCP ? "eager" : "lazy";
  const fetch = isLCP ? 'fetchpriority="high"' : 'decoding="async"';
  const srcsetAttr = srcset ? `srcset="${quoteAttr(srcset)}" sizes="${IMAGE_SIZES}"` : "";
  const imgTag = `<img
    class="markdown-img-link"
    src="${quoteAttr(proxified)}"
    ${srcsetAttr}
    loading="${loading}"
    ${fetch}
    itemprop="image"
  />`;
  if (!forApp) {
    const sources2 = buildPictureSources(decoded);
    if (sources2) {
      return `<picture><source type="image/avif" srcset="${quoteAttr(sources2.avif)}" sizes="${IMAGE_SIZES}" /><source type="image/webp" srcset="${quoteAttr(sources2.webp)}" sizes="${IMAGE_SIZES}" />${imgTag}</picture>`;
    }
  }
  return imgTag;
}

// src/methods/placeholder-delimiter.ts
var active = null;
var activePlaceholderDelimiter = () => active;
function withPlaceholderDelimiter(delimiter, render) {
  const previous = active;
  active = delimiter;
  try {
    return render();
  } finally {
    active = previous;
  }
}

// src/methods/a.method.ts
var NOFOLLOW_REPUTATION_THRESHOLD = 40;
var FOLLOW_PAYOUT_THRESHOLD = 5;
function getExternalLinkRel(seoContext) {
  if (seoContext?.authorReputation !== void 0 && seoContext?.postPayout !== void 0 && seoContext.authorReputation >= NOFOLLOW_REPUTATION_THRESHOLD && seoContext.postPayout > FOLLOW_PAYOUT_THRESHOLD) {
    return "noopener";
  }
  return "nofollow ugc noopener";
}
function renderPlainVideoLink(el, provider, embedSrc, renderOptions) {
  const baseClass = `markdown-video-link markdown-video-link-${provider}`;
  el.setAttribute("class", baseClass);
  el.removeAttribute("href");
  el.textContent = "";
  el.setAttribute("data-embed-src", embedSrc);
  if (renderOptions?.embedVideosDirectly) {
    const wrapper = el.ownerDocument.createElement("span");
    wrapper.setAttribute("class", "er-embed-frame");
    wrapper.setAttribute("style", "display:block");
    const frame = el.ownerDocument.createElement("iframe");
    frame.setAttribute("src", embedSrc);
    frame.setAttribute("title", "Video player");
    frame.setAttribute(
      "allow",
      "accelerometer; encrypted-media; gyroscope; picture-in-picture; web-share"
    );
    frame.setAttribute("allowfullscreen", "");
    wrapper.appendChild(frame);
    el.appendChild(wrapper);
    el.setAttribute("class", `${baseClass} er-embed`);
    return;
  }
  const play = el.ownerDocument.createElement("span");
  play.setAttribute("class", "markdown-video-play");
  el.appendChild(play);
}
var normalizeValue = (value) => value ? value.trim() : "";
var matchesHref = (href, value) => {
  const normalizedHref = normalizeValue(href);
  if (!normalizedHref) {
    return false;
  }
  return normalizeValue(value) === normalizedHref;
};
var normalizeDisplayText = (text3) => {
  const comment2 = commentInHash(text3.trim());
  if (comment2) return `@${comment2.author}/${comment2.permlink}`;
  const beforeTrailingSlash = text3.trim().replace(/^https?:\/\/(www\.)?(ecency\.com|peakd\.com|hive\.blog|leofinance\.io|inleo\.io|snapie\.io|hivesuite\.app)/i, "").replace(/^\/+/, "").split("?")[0].replace(/#@.*$/i, "");
  return trimTrailingSlash(beforeTrailingSlash).toLowerCase();
};
var getInlineMeta = (el, href, author, permlink, communityTag) => {
  const textMatches = matchesHref(href, el.textContent);
  const titleMatches = matchesHref(href, el.getAttribute("title"));
  const normalizedDisplay = normalizeDisplayText(el.textContent || "");
  const normalizedTarget = `@${author}/${permlink}`.toLowerCase();
  const expectedDisplays = /* @__PURE__ */ new Set([normalizedTarget]);
  if (communityTag) {
    expectedDisplays.add(`${communityTag.toLowerCase()}/${normalizedTarget}`);
  }
  const sophisticatedMatch = normalizedDisplay === normalizedTarget || (communityTag ? normalizedDisplay === `${communityTag.toLowerCase()}/${normalizedTarget}` : false);
  return {
    textMatches,
    titleMatches,
    isInline: textMatches || titleMatches || sophisticatedMatch
  };
};
var addLineBreakBeforePostLink = (el, forApp, isInline) => {
  if (forApp && isInline && el.parentNode) {
    const br = el.ownerDocument.createElement("br");
    el.parentNode.insertBefore(br, el);
  }
};
function linkPost(el, href, postAuthor, rest, tag, forApp, communityTag) {
  const { author, permlink } = addressedPost(postAuthor.replace("@", ""), rest);
  if (!isValidPermlink(permlink)) return false;
  el.setAttribute("class", "markdown-post-link");
  const inlineMeta = getInlineMeta(el, href, author, permlink, communityTag);
  if (inlineMeta.textMatches) {
    el.textContent = `@${author}/${permlink}`;
  }
  const isInline = inlineMeta.isInline;
  if (forApp) {
    el.removeAttribute("href");
    el.setAttribute("data-href", href);
    el.setAttribute("data-is-inline", "" + isInline);
    el.setAttribute("data-tag", tag);
    el.setAttribute("data-author", author);
    el.setAttribute("data-permlink", permlink);
  } else {
    const h = `/@${author}/${permlink}`;
    el.setAttribute("href", h);
    el.setAttribute("data-is-inline", "" + isInline);
  }
  addLineBreakBeforePostLink(el, forApp, isInline);
  return true;
}
function isInSiteHref(href) {
  try {
    return WHITE_LIST.includes(new URL(href.trim(), "https://ecency.com/").hostname.replace(/^www\./, ""));
  } catch {
    return false;
  }
}
var OWN_PAGE_REGEX = /^(?:https:\/\/(?:www\.)?ecency\.com)?\/(?:[^/\\?#@\s]+\/)?@[^/\\?#\s]+\/[^/\\?#\s]/i;
var CHIP_CLASS_TOKENS = /* @__PURE__ */ new Set(["markdown-author-link", "markdown-tag-link", "er-author", "er-author-link", "er-tag", "er-tag-link"]);
function a(el, forApp, parentDomain = "ecency.com", seoContext, renderOptions) {
  if (!el || !el.parentNode) {
    return;
  }
  let href = el.getAttribute("href");
  if (!href) {
    return;
  }
  const trimmed = href.trim().replace(/[\t\n\r\f\v\0]/g, "").toLowerCase();
  const isSafeScheme = /^(https?|mailto|hive|tel|web\+[a-z0-9.+-]+):/i.test(trimmed);
  const isRelative = /^(\/\/|\/[^/]?|#|\?|[a-z0-9._\-]+(\/|$))/i.test(trimmed);
  if (!isSafeScheme && !isRelative) {
    el.removeAttribute("href");
    return;
  }
  const className = el.getAttribute("class");
  const classTokens = (className || "").split(/\s+/);
  const isChip = classTokens.some((token) => CHIP_CLASS_TOKENS.has(token));
  if (isChip && isInSiteHref(href)) {
    el.removeAttribute("rel");
    if (el.getAttribute("target")) {
      el.setAttribute("rel", getExternalLinkRel(seoContext));
    }
    return;
  }
  let refusedImage = false;
  if (href.match(IMG_REGEX) && // Not `.ico` in `.icons/readme` nor `.jpg` in `photo.jpg.html` (imageUrlEnd).
  imageUrlEnd(href) !== -1 && href.trim().replace(/&amp;/g, "&") === getSerializedInnerHTML(el).trim().replace(/&amp;/g, "&")) {
    const isLCP = false;
    const imgHTML = createImageHTML(href, isLCP, forApp);
    refusedImage = !imgHTML;
    if (imgHTML) {
      const doc = DOMParser.parseFromString(imgHTML, "text/html");
      const replaceNode = doc.body?.firstChild || doc.firstChild;
      if (replaceNode && el.parentNode) {
        const importedNode = el.ownerDocument.importNode(replaceNode, true);
        replaceInLongList(el, importedNode);
      }
      return;
    }
  }
  if (!refusedImage && href.match(IPFS_REGEX) && href.trim().replace(/&amp;/g, "&") === getSerializedInnerHTML(el).trim().replace(/&amp;/g, "&") && href.indexOf("#") === -1) {
    if (forApp) {
      el.setAttribute("data-href", href);
      el.removeAttribute("href");
    }
    el.setAttribute("class", "markdown-img-link");
    removeChildNodes(el);
    const img2 = el.ownerDocument.createElement("img");
    img2.setAttribute("src", href);
    el.appendChild(img2);
    return;
  }
  const address = trimTrailingSlash(href.trim());
  const postMatch = address.match(POST_REGEX);
  if (postMatch && WHITE_LIST.includes(postMatch[1].replace(/^www\./, ""))) {
    if (linkPost(el, href, postMatch[3], postMatch[4], postMatch[2], forApp)) return;
  }
  const mentionMatch = address.match(MENTION_REGEX);
  const mentioned = mentionMatch ? mentionMatch[2].replace("@", "").toLowerCase() : "";
  if (mentionMatch && WHITE_LIST.includes(mentionMatch[1].replace(/^www\./, "")) && isValidUsername(mentioned)) {
    const author = mentioned;
    el.setAttribute("class", "markdown-author-link");
    if (author.indexOf("/") === -1) {
      if (el.textContent === href) {
        el.textContent = `@${author}`;
      }
      if (forApp) {
        el.removeAttribute("href");
        el.setAttribute("data-author", author);
      } else {
        const h = `/@${author}`;
        el.setAttribute("href", h);
      }
    }
    return;
  }
  const tpostMatch = address.match(INTERNAL_POST_TAG_REGEX);
  let isValidDomain = false;
  if (tpostMatch && tpostMatch.length === 4) {
    if (tpostMatch[1].indexOf("/") === 0) {
      const path = href.split(/[?#]/, 1)[0];
      const delimiter = activePlaceholderDelimiter();
      const placeholder = path.includes("\u200B") || delimiter !== null && path.includes(delimiter);
      isValidDomain = !placeholder && isInSiteHref(href);
    } else if (tpostMatch[1].includes(".")) {
      const domain = tpostMatch[1].replace(/^https?:\/\//, "").replace(/^www\./, "");
      isValidDomain = WHITE_LIST.includes(domain);
    }
  }
  if (isValidDomain) {
    const pathSegment = tpostMatch[3].split("?")[0];
    if (SECTION_LIST.some((v) => pathSegment === v || pathSegment.startsWith(v + "/"))) {
      const author = tpostMatch[2].replace("@", "").toLowerCase();
      const section = tpostMatch[3];
      if (isValidPermlink(section)) {
        el.setAttribute("class", "markdown-profile-link");
        if (el.textContent === href) {
          el.textContent = `@${author}/${section}`;
        }
        const external1 = renderOptions?.externalProfileBase;
        if (forApp || external1) {
          el.setAttribute("href", `${external1 ?? "https://ecency.com"}/@${author}/${section}`);
        } else {
          const h = `/@${author}/${section}`;
          el.setAttribute("href", h);
        }
        return;
      }
    } else {
      let tag = "post";
      if (tpostMatch[1] && !tpostMatch[1].includes(".")) {
        [, tag] = tpostMatch;
        tag = tag.replace("/", "");
      }
      const communityTag = tag.toLowerCase().startsWith("hive-") ? tag : void 0;
      if (linkPost(el, href, tpostMatch[2], tpostMatch[3], tag, forApp, communityTag)) return;
    }
  }
  const imentionMatch = address.match(INTERNAL_MENTION_REGEX);
  const imentioned = imentionMatch ? imentionMatch[0].replace("/@", "").toLowerCase() : "";
  if (isValidUsername(imentioned)) {
    const author = imentioned;
    el.setAttribute("class", "markdown-author-link");
    if (author.indexOf("/") === -1) {
      if (el.textContent === href) {
        el.textContent = `@${author}`;
      }
      if (forApp) {
        el.removeAttribute("href");
        el.setAttribute("data-author", author);
      } else {
        const h = `/@${author}`;
        el.setAttribute("href", h);
      }
    }
    return;
  }
  const cpostMatch = address.match(INTERNAL_POST_REGEX);
  if (cpostMatch && cpostMatch.length === 3 && cpostMatch[1].indexOf("@") === 0) {
    const pathSegment2 = cpostMatch[2].split("?")[0];
    if (SECTION_LIST.some((v) => pathSegment2 === v || pathSegment2.startsWith(v + "/"))) {
      el.setAttribute("class", "markdown-profile-link");
      const author = cpostMatch[1].replace("@", "").toLowerCase();
      const section = cpostMatch[2];
      if (el.textContent === href) {
        el.textContent = `@${author}/${section}`;
      }
      const external2 = renderOptions?.externalProfileBase;
      if (forApp || external2) {
        el.setAttribute("href", `${external2 ?? "https://ecency.com"}/@${author}/${section}`);
      } else {
        const h = `/@${author}/${section}`;
        el.setAttribute("href", h);
      }
      return;
    } else if (linkPost(el, href, cpostMatch[1], cpostMatch[2], "post", forApp)) {
      return;
    }
  }
  const topicMatch = href.match(TOPIC_REGEX);
  if (topicMatch && WHITE_LIST.includes(topicMatch[1].replace(/^www\./, "")) && topicMatch.length === 4) {
    el.setAttribute("class", "markdown-tag-link");
    const filter = topicMatch[2];
    const tag = topicMatch[3];
    if (el.textContent === href) {
      el.textContent = `/${filter}/${tag}`;
    }
    if (forApp) {
      el.removeAttribute("href");
      el.setAttribute("data-filter", filter);
      el.setAttribute("data-tag", tag);
    } else {
      const h = `/${filter}/${tag}`;
      el.setAttribute("href", h);
    }
    return;
  }
  const itopicMatch = href.match(INTERNAL_TOPIC_REGEX);
  if (itopicMatch && itopicMatch.length === 3) {
    el.setAttribute("class", "markdown-tag-link");
    const filter = itopicMatch[1];
    const tag = itopicMatch[2];
    if (el.textContent === href) {
      el.textContent = `/${filter}/${tag}`;
    }
    if (forApp) {
      el.removeAttribute("href");
      el.setAttribute("data-filter", filter);
      el.setAttribute("data-tag", tag);
    } else {
      const h = `/${filter}/${tag}`;
      el.setAttribute("href", h);
    }
    return;
  }
  const comMatch = href.match(CUSTOM_COMMUNITY_REGEX);
  if (comMatch && WHITE_LIST.includes(comMatch[1].replace(/^www\./, ""))) {
    el.setAttribute("class", "markdown-community-link");
    const community = comMatch[2];
    const section = /^\/([a-z]+)(?=[/?#]|$)/i.exec(comMatch[3])?.[1].toLowerCase();
    const filter = section && COMMUNITY_SECTION_LIST.includes(section) ? section : "created";
    if (el.textContent === href) {
      el.textContent = `${filter}/${community}`;
    }
    if (forApp) {
      el.removeAttribute("href");
      el.setAttribute("data-community", community);
      el.setAttribute("data-filter", filter);
    } else {
      const h = `/${filter}/${community}`;
      el.setAttribute("href", h);
    }
    return;
  }
  const cccMatch = address.match(CCC_REGEX);
  if (cccMatch && WHITE_LIST.includes(cccMatch[1].replace(/^www\./, ""))) {
    if (linkPost(el, href, cccMatch[2], cccMatch[3], "ccc", forApp)) return;
  }
  const BCmatch = href.match(BITCHUTE_REGEX);
  if (BCmatch && BCmatch[1] && el.textContent.trim() === href) {
    renderPlainVideoLink(el, "bitchute", `https://www.bitchute.com/embed/${BCmatch[1]}/`, renderOptions);
    return;
  }
  const RBmatch = href.match(RUMBLE_REGEX);
  if (RBmatch && RBmatch[1] && el.textContent.trim() === href) {
    renderPlainVideoLink(el, "rumble", `https://www.rumble.com/embed/${RBmatch[1]}/?pub=4`, renderOptions);
    return;
  }
  const BNmatch = href.match(BRIGHTEON_REGEX);
  if (BNmatch && BNmatch[2] && el.textContent.trim() === href) {
    renderPlainVideoLink(el, "brighteon", `https://www.brighteon.com/embed/${BNmatch[2]}`, renderOptions);
    return;
  }
  const ODmatch = href.match(ODYSEE_WATCH_REGEX);
  if (ODmatch && ODmatch[1] && el.textContent.trim() === href) {
    renderPlainVideoLink(el, "odysee", `https://odysee.com/$/embed/${ODmatch[1]}`, renderOptions);
    return;
  }
  let match = href.match(YOUTUBE_REGEX);
  if (match && match[1] && el.textContent.trim() === href) {
    const videoClass = youtubeVideoLinkClass(match[0]);
    el.setAttribute("class", videoClass);
    el.removeAttribute("href");
    const vid = match[1];
    const thumbnail = proxifyImageSrc(`https://img.youtube.com/vi/${vid.split("?")[0]}/hqdefault.jpg`, 0, 0, "match");
    const startTime = extractYtStartTime(href);
    el.textContent = "";
    el.setAttribute("data-embed-src", youtubeEmbedSrc(vid, startTime, true));
    el.setAttribute("data-youtube", vid);
    if (startTime) {
      el.setAttribute("data-start-time", startTime);
    }
    if (renderOptions?.embedVideosDirectly) {
      const directSrc = youtubeEmbedSrc(vid, startTime, false);
      const wrapper = el.ownerDocument.createElement("span");
      wrapper.setAttribute("class", "er-youtube-frame");
      wrapper.setAttribute("style", "display:block");
      const iframe2 = el.ownerDocument.createElement("iframe");
      iframe2.setAttribute("class", "youtube-player");
      iframe2.setAttribute("src", directSrc);
      iframe2.setAttribute("title", "YouTube video");
      iframe2.setAttribute("allow", "accelerometer; encrypted-media; gyroscope; picture-in-picture; web-share");
      iframe2.setAttribute("allowfullscreen", "");
      wrapper.appendChild(iframe2);
      el.appendChild(wrapper);
      el.setAttribute("class", `${videoClass} er-youtube`);
    } else {
      const thumbImg = el.ownerDocument.createElement("img");
      thumbImg.setAttribute("class", "no-replace video-thumbnail");
      markInternalThumbnail(thumbImg);
      thumbImg.setAttribute("itemprop", "thumbnailUrl");
      thumbImg.setAttribute("src", thumbnail);
      const play = el.ownerDocument.createElement("span");
      play.setAttribute("class", "markdown-video-play");
      el.appendChild(thumbImg);
      el.appendChild(play);
    }
    return;
  }
  const unlistedVimeo = href.match(VIMEO_UNLISTED_REGEX);
  const vimeoId = unlistedVimeo?.[1] ?? href.match(VIMEO_REGEX)?.[3];
  if (vimeoId && href === el.textContent) {
    el.setAttribute("class", "markdown-video-link markdown-video-link-vimeo");
    el.removeAttribute("href");
    const embedSrc = vimeoEmbedSrc(vimeoId, href, unlistedVimeo?.[2]);
    el.textContent = "";
    const ifr = el.ownerDocument.createElement("iframe");
    ifr.setAttribute("frameborder", "0");
    ifr.setAttribute("allowfullscreen", "true");
    ifr.setAttribute("src", embedSrc);
    el.appendChild(ifr);
    return;
  }
  match = href.match(TWITCH_REGEX);
  if (match && match[2] && href === el.textContent) {
    el.setAttribute("class", "markdown-video-link markdown-video-link-twitch");
    el.removeAttribute("href");
    let embedSrc = "";
    const parent = parentDomain ? `&parent=${parentDomain}` : "";
    if (match[1] === void 0) {
      embedSrc = `https://player.twitch.tv/?channel=${match[2]}${parent}`;
    } else if (match[1] === "videos") {
      embedSrc = `https://player.twitch.tv/?video=${match[2]}${parent}`;
    } else {
      embedSrc = `https://player.twitch.tv/?channel=${match[2]}${parent}`;
    }
    el.textContent = "";
    const ifr = el.ownerDocument.createElement("iframe");
    ifr.setAttribute("frameborder", "0");
    ifr.setAttribute("allowfullscreen", "true");
    ifr.setAttribute("src", embedSrc);
    el.appendChild(ifr);
    return;
  }
  if (el.textContent.trim() === href) {
    SPOTIFY_REGEX.lastIndex = 0;
    match = SPOTIFY_REGEX.exec(href);
    if (match && match[1]) {
      el.setAttribute("class", "markdown-audio-link markdown-audio-link-spotify");
      el.removeAttribute("href");
      const embedSrc = `https://open.spotify.com/embed/playlist/${match[1]}`;
      el.textContent = "";
      const ifr = el.ownerDocument.createElement("iframe");
      ifr.setAttribute("frameborder", "0");
      ifr.setAttribute("allowfullscreen", "true");
      ifr.setAttribute("src", embedSrc);
      ifr.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups");
      el.appendChild(ifr);
      return;
    }
  }
  match = href.match(LOOM_REGEX);
  if (match && match[2] && el.textContent.trim() === href) {
    el.setAttribute("class", "markdown-video-link markdown-video-link-loom");
    el.removeAttribute("href");
    const embedSrc = `https://www.loom.com/embed/${match[2]}`;
    el.textContent = "";
    const ifr = el.ownerDocument.createElement("iframe");
    ifr.setAttribute("frameborder", "0");
    ifr.setAttribute("allowfullscreen", "true");
    ifr.setAttribute("src", embedSrc);
    ifr.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups");
    el.appendChild(ifr);
    return;
  }
  match = href.match(SPEAK_REGEX);
  if (match) {
    const imgEls = el.getElementsByTagName("img");
    if (imgEls.length === 1 || el.textContent.trim() === href) {
      if ((match[1] || match[2]) && match[3]) {
        const videoHref = `https://play.3speak.tv/watch?v=${match[3]}&mode=iframe`;
        el.setAttribute("class", "markdown-video-link markdown-video-link-speak");
        el.removeAttribute("href");
        el.setAttribute("data-embed-src", videoHref);
        if (el.textContent.trim() === href) {
          el.textContent = "";
        }
        if (renderOptions?.embedVideosDirectly) {
          const directSrc = `${videoHref}&autoplay=false`;
          const wrapper = el.ownerDocument.createElement("span");
          wrapper.setAttribute("class", "er-speak-frame");
          wrapper.setAttribute("style", "display:block");
          const iframe2 = el.ownerDocument.createElement("iframe");
          iframe2.setAttribute("class", "speak-iframe");
          iframe2.setAttribute("src", directSrc);
          iframe2.setAttribute("title", "3Speak video");
          iframe2.setAttribute("allow", "accelerometer; encrypted-media; gyroscope; picture-in-picture; web-share");
          iframe2.setAttribute("allowfullscreen", "");
          wrapper.appendChild(iframe2);
          el.appendChild(wrapper);
          el.setAttribute("class", "markdown-video-link markdown-video-link-speak er-speak");
        } else {
          if (imgEls.length === 1) {
            const src = imgEls[0].getAttribute("src");
            if (src) {
              const thumbnail = proxifyImageSrc(src.replace(/\s+/g, ""), 0, 0, "match");
              const thumbImg = el.ownerDocument.createElement("img");
              thumbImg.setAttribute("class", "no-replace video-thumbnail");
              markInternalThumbnail(thumbImg);
              thumbImg.setAttribute("itemprop", "thumbnailUrl");
              thumbImg.setAttribute("src", thumbnail);
              el.appendChild(thumbImg);
              el.removeChild(imgEls[0]);
            }
          }
          const play = el.ownerDocument.createElement("span");
          play.setAttribute("class", "markdown-video-play");
          el.appendChild(play);
        }
        return;
      }
    }
  }
  if (href.match(SPEAK_AUDIO_REGEX) && el.textContent.trim() === href) {
    el.setAttribute("class", "markdown-audio-link markdown-audio-link-speak");
    el.removeAttribute("href");
    const embedSrc = /[?&]iframe=/.test(href) ? href : `${href}&iframe=1`;
    const finalSrc = /[?&]mode=/.test(embedSrc) ? embedSrc : `${embedSrc}&mode=compact`;
    el.textContent = "";
    const ifr = el.ownerDocument.createElement("iframe");
    ifr.setAttribute("frameborder", "0");
    ifr.setAttribute("src", finalSrc);
    ifr.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups");
    el.appendChild(ifr);
    return;
  }
  if (href.match(LIKETU_AUDIO_REGEX)) {
    el.setAttribute("class", "markdown-audio-link markdown-audio-link-liketu");
    el.removeAttribute("href");
    el.textContent = "";
    const audio = el.ownerDocument.createElement("audio");
    audio.setAttribute("controls", "");
    audio.setAttribute("preload", "metadata");
    audio.setAttribute("src", href);
    el.appendChild(audio);
    return;
  }
  const matchT = href.match(TWITTER_REGEX);
  if (matchT && el.textContent.trim() === href) {
    TWITTER_REGEX.lastIndex = 0;
    const e = TWITTER_REGEX.exec(href);
    if (e) {
      const url = stripHtmlTags(e[0]);
      const author = stripHtmlTags(e[1]);
      const blockquote2 = el.ownerDocument.createElement("blockquote");
      blockquote2.setAttribute("class", "twitter-tweet");
      const p2 = el.ownerDocument.createElement("p");
      p2.textContent = url;
      const textNode = el.ownerDocument.createTextNode("- ");
      const a2 = el.ownerDocument.createElement("a");
      a2.setAttribute("href", url);
      a2.textContent = author;
      blockquote2.appendChild(p2);
      blockquote2.appendChild(textNode);
      blockquote2.appendChild(a2);
      if (el.parentNode) {
        replaceInLongList(el, blockquote2);
      }
      return;
    }
  }
  if (href.indexOf("https://hivesigner.com/sign/account-witness-vote?witness=") === 0 && forApp) {
    el.setAttribute("class", "markdown-witnesses-link");
    el.setAttribute("data-href", href);
    el.removeAttribute("href");
    return;
  }
  if (href.indexOf("hivesigner.com/sign/update-proposal-votes?proposal_ids") >= 0 && forApp) {
    try {
      const m = decodeURI(href).match(/proposal_ids=\[(\d+)]/);
      if (m) {
        el.setAttribute("class", "markdown-proposal-link");
        el.setAttribute("data-href", href);
        el.setAttribute("data-proposal", m[1]);
        el.removeAttribute("href");
        return;
      }
    } catch (e) {
    }
  }
  if (!forApp && !renderOptions?.externalProfileBase && OWN_PAGE_REGEX.test(address) && isInSiteHref(href)) {
    el.setAttribute("class", "markdown-profile-link");
    el.removeAttribute("target");
    el.removeAttribute("rel");
    return;
  }
  el.setAttribute("class", "markdown-external-link");
  if (!/^((#)|(mailto:)|(tel:)|(web\+[a-z0-9.+-]+:)|(\/(?!\/))|(((steem|hive|esteem|ecency|https?):)?\/\/))/i.test(href)) {
    href = `https://${href}`;
  }
  if (forApp) {
    el.removeAttribute("rel");
    el.removeAttribute("target");
    el.setAttribute("data-href", href);
    const match2 = href.match(YOUTUBE_REGEX);
    if (match2 && match2[1]) {
      const vid = match2[1];
      el.setAttribute("data-youtube", vid);
      const startTime = extractYtStartTime(href);
      if (startTime) {
        el.setAttribute("data-start-time", startTime);
      }
    }
    el.removeAttribute("href");
  } else {
    const matchS = href.trim().startsWith("#");
    if (matchS) {
      el.setAttribute("class", "markdown-internal-link");
      el.removeAttribute("rel");
      el.removeAttribute("target");
    } else {
      el.setAttribute("target", "_blank");
      el.setAttribute("rel", getExternalLinkRel(seoContext));
    }
    el.setAttribute("href", href);
  }
}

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
    const params = written.filter((param, i2) => i2 === at || !isParent(param));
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
    const video2 = el.ownerDocument.createElement("video");
    video2.setAttribute("src", src);
    video2.setAttribute("controls", "");
    el.parentNode.insertBefore(video2, el);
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

// src/methods/p.method.ts
function p(el) {
  const dir = el.getAttribute("dir");
  if (!dir) {
    el.setAttribute("dir", "auto");
  }
}

// src/methods/linkify.method.ts
var RUN_TAG = "#[-a-z\\d]+";
var RUN_MENTION = "[@\uFF20][a-z][-.a-z\\d^/]+[a-z\\d]";
var RUN_ITEM = new RegExp(`${RUN_TAG}|${RUN_MENTION}`, "gi");
var TAG_RUN = new RegExp(`(^|\\s|>|&gt;)(${RUN_TAG}(?:${RUN_TAG}|${RUN_MENTION})*)`, "gi");
var MENTION_RUN = new RegExp(
  `(^|[^a-zA-Z0-9_!#$%&*@\uFF20/]|(^|[^a-zA-Z0-9_+~.-/]))[@\uFF20]([a-z][-.a-z\\d^/]+[a-z\\d])((?:${RUN_MENTION}|${RUN_TAG})*)`,
  "gi"
);
function itemsLength(items, count) {
  let n = 0;
  for (let i2 = 0; i2 < count; i2++) n += items[i2].length;
  return n;
}
function replaceRuns(content, re, fn) {
  re.lastIndex = 0;
  let out = "";
  let last = 0;
  let match;
  while (match = re.exec(content)) {
    const [replacement, consumed] = fn(match);
    out += content.slice(last, match.index) + replacement;
    last = match.index + Math.max(consumed, 1);
    re.lastIndex = last;
  }
  return out + content.slice(last);
}
function isLinkableMention(mention) {
  const user = mention.substring(1);
  return user.indexOf("/") === -1 && isValidUsername(user);
}
var URL_TOKEN_RE = /https?:\/\/(?:[^\s<>"'&]|&(?!lt;|gt;))+/gi;
var attr = (value) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function linkify(content, forApp, renderOptions) {
  const authorPlaceholders = [];
  const tagHtml = (tag) => {
    const tagLower = tag.substring(1).toLowerCase();
    if (!forApp) {
      return renderOptions?.inertAuthorAndTagChips ? `<span class="er-tag er-tag-link">${tag}</span>` : `<a class="er-tag er-tag-link" href="/trending/${attr(tagLower)}">${tag}</a>`;
    }
    return `<a class="markdown-tag-link" data-tag="${attr(tagLower)}">${tag}</a>`;
  };
  const mentionHtml = (mention, before, placeholder) => {
    if (!isLinkableMention(mention)) return null;
    const user = mention.substring(1);
    const userLower = user.toLowerCase();
    let html;
    if (!forApp) {
      const avatarSrc = `${getProxyBase()}/u/${userLower}/avatar/small`;
      const inner = `<img class="er-author-link-image" src="${attr(avatarSrc)}" alt="${attr(userLower)}"/>@${userLower}`;
      html = renderOptions?.inertAuthorAndTagChips ? `${before}<span class="er-author er-author-link">${inner}</span>` : `${before}<a class="er-author er-author-link" href="/@${attr(userLower)}">${inner}</a>`;
    } else {
      html = `${before}<a class="markdown-author-link" data-author="${attr(userLower)}">@${user}</a>`;
      if (!placeholder) return html;
    }
    const token = `\u200C${authorPlaceholders.length}\u200C`;
    authorPlaceholders.push(html);
    return token;
  };
  const linkRun = (items, before, placeholder) => {
    let out = "";
    let pending = before;
    for (let i2 = 0; i2 < items.length; i2++) {
      const item = items[i2];
      const html = item[0] === "#" ? /^#\d+$/.test(item) ? null : pending + tagHtml(item) : mentionHtml(item, pending, placeholder);
      if (html === null) return [out, i2];
      out += html;
      pending = "";
    }
    return [out, items.length];
  };
  content = replaceRuns(content, TAG_RUN, (match) => {
    const before = match[1];
    const items = match[2].match(RUN_ITEM);
    const preceding = before === ">" || before === "&gt;" || /^\s$/.test(before) ? before : "";
    const [html, linked] = linkRun(items, preceding, true);
    if (linked === 0) {
      const head = before.length + items[0].length;
      return [match[0].substring(0, head), head];
    }
    return [html, before.length + itemsLength(items, linked)];
  });
  content = replaceRuns(content, MENTION_RUN, (match) => {
    const preceedings = match[1] || "";
    const user = match[3];
    const rest = match[4];
    const head = match[0].length - rest.length;
    const first = match[0].substring(head - user.length - 1, head);
    const items = [first, ...rest.match(RUN_ITEM) ?? []];
    const [html, linked] = linkRun(items, preceedings, false);
    if (linked === 0) return [match[0].substring(0, head), head];
    return [html, head - first.length + itemsLength(items, linked)];
  });
  content = content.replace(
    /(^|\s)\/([a-z0-9-]+)\/@([\w.\d-]+)\/(\S+)/gi,
    (match, preceding, tag, author, p3) => {
      const { author: authorLower, permlink } = addressedPost(author.toLowerCase(), p3);
      if (!isValidUsername(authorLower)) return match;
      if (!isValidPermlink(permlink)) return match;
      if (SECTION_LIST.includes(permlink)) {
        const external = renderOptions?.externalProfileBase;
        const attrs = forApp || external ? `href="${external ?? "https://ecency.com"}/@${authorLower}/${permlink}"` : `href="/@${authorLower}/${permlink}"`;
        return `${preceding}<a class="markdown-profile-link" ${attrs}>@${authorLower}/${permlink}</a>`;
      } else {
        const attrs = forApp ? `data-author="${authorLower}" data-tag="${tag}" data-permlink="${permlink}"` : `href="/@${authorLower}/${permlink}"`;
        return `${preceding}<a class="markdown-post-link" ${attrs}>@${authorLower}/${permlink}</a>`;
      }
    }
  );
  content = content.replace(
    /((^|\s)\/@[\w.\d-]+)\/(\S+)/gi,
    (match, u, _p1, p3) => {
      const { author: uu, permlink } = addressedPost(u.trim().toLowerCase().replace("/@", "").replace("@", ""), p3);
      if (!isValidPermlink(permlink)) return match;
      if (SECTION_LIST.includes(permlink)) {
        const external = renderOptions?.externalProfileBase;
        const attrs = forApp || external ? `href="${external ?? "https://ecency.com"}/@${uu}/${permlink}"` : `href="/@${uu}/${permlink}"`;
        return ` <a class="markdown-profile-link" ${attrs}>@${uu}/${permlink}</a>`;
      } else {
        const attrs = forApp ? `data-author="${uu}" data-tag="post" data-permlink="${permlink}"` : `href="/@${uu}/${permlink}"`;
        return ` <a class="markdown-post-link" ${attrs}>@${uu}/${permlink}</a>`;
      }
    }
  );
  let firstImageUsed = false;
  content = content.replace(URL_TOKEN_RE, (escaped) => {
    const token = unescapeAmp(escaped);
    const end = imageUrlEnd(token);
    if (end === -1) return escaped;
    const isLCP = !firstImageUsed;
    firstImageUsed = true;
    return createImageHTML(token.slice(0, end), isLCP, forApp) + token.slice(end);
  });
  if (authorPlaceholders.length > 0) {
    const restored = /* @__PURE__ */ new Set();
    const token = /\u200C(\d+)(?=\u200C)/g;
    let out = "";
    let last = 0;
    let match;
    while (match = token.exec(content)) {
      const index = Number(match[1]);
      if (index >= authorPlaceholders.length || restored.has(index)) continue;
      restored.add(index);
      const end = match.index + match[0].length + 1;
      out += content.slice(last, match.index) + authorPlaceholders[index];
      last = end;
      token.lastIndex = end;
    }
    content = out + content.slice(last);
  }
  return content;
}

// src/methods/text.method.ts
function hasAncestor(node, tagNames) {
  let current = node.parentNode;
  while (current) {
    if (tagNames.includes(current.nodeName.toLowerCase())) {
      return true;
    }
    current = current.parentNode;
  }
  return false;
}
var CHIP_CLASSES = ["er-author-link", "er-tag-link"];
function hasChipAncestor(node) {
  let current = node.parentNode;
  while (current) {
    const el = current;
    const className = typeof el.getAttribute === "function" ? el.getAttribute("class") : null;
    if (className && className.split(/\s+/).some((token) => CHIP_CLASSES.includes(token))) {
      return true;
    }
    current = current.parentNode;
  }
  return false;
}
var ADDRESS_START = /(?:https?:\/\/)?[\w.-]{0,60}$/i;
var ADDRESS_REST = /^(?:[?&#/][\w\-.~:/?#@$&*+=%]*)?/;
function videoCard(doc, match, address, isFurther) {
  const vid = match[1];
  const container = doc.createElement("p");
  const anchor = doc.createElement("a");
  anchor.setAttribute("class", youtubeVideoLinkClass(match[0]));
  const startTime = extractYtStartTime(address);
  anchor.setAttribute("data-embed-src", youtubeEmbedSrc(vid, startTime, true));
  anchor.setAttribute("data-youtube", vid);
  if (startTime) anchor.setAttribute("data-start-time", startTime);
  const thumbImg = doc.createElement("img");
  thumbImg.setAttribute("class", "no-replace video-thumbnail");
  markInternalThumbnail(thumbImg);
  if (isFurther) thumbImg.setAttribute("loading", "lazy");
  thumbImg.setAttribute("src", proxifyImageSrc(`https://img.youtube.com/vi/${vid.split("?")[0]}/hqdefault.jpg`, 0, 0, "match"));
  anchor.appendChild(thumbImg);
  const play = doc.createElement("span");
  play.setAttribute("class", "markdown-video-play");
  anchor.appendChild(play);
  container.appendChild(anchor);
  return container;
}
function text(node, forApp, renderOptions) {
  if (!node || !node.parentNode) {
    return;
  }
  if (hasAncestor(node, ["a", "code", "pre"])) {
    return;
  }
  if (renderOptions?.inertAuthorAndTagChips && hasChipAncestor(node)) {
    return;
  }
  const nodeValue = node.nodeValue || "";
  const escaped = escapeText(nodeValue);
  const linkified = linkify(escaped, forApp, renderOptions);
  if (linkified !== escaped) {
    const doc2 = DOMParser.parseFromString(
      `<span class="wr">${linkified}</span>`,
      "text/html"
    );
    const replaceNode = doc2.body?.firstChild || doc2.firstChild;
    if (replaceNode) {
      replaceInLongList(node, replaceNode);
    }
    return;
  }
  const doc = node.ownerDocument;
  const parts = doc.createDocumentFragment();
  let end = 0;
  for (const word of regexMatches(nodeValue, /(?:https?:\/\/)?(?:(?!https?:\/\/)\S)+/gi)) {
    const match = YOUTUBE_REGEX.exec(word[0]);
    if (!match) continue;
    const start = match.index - ADDRESS_START.exec(word[0].slice(Math.max(0, match.index - 70), match.index))[0].length;
    const rest = ADDRESS_REST.exec(word[0].slice(match.index + match[0].length))[0].replace(/[.:?*~]{1,9}$/, "");
    const address = word[0].slice(start, match.index + match[0].length) + rest;
    const before = nodeValue.slice(end, word.index + start);
    if (before) parts.appendChild(doc.createTextNode(before));
    parts.appendChild(videoCard(doc, match, address, end > 0));
    end = word.index + start + address.length;
  }
  if (end > 0) {
    const after = nodeValue.slice(end);
    if (after) parts.appendChild(doc.createTextNode(after));
    replaceInLongList(node, parts);
    return;
  }
  if (nodeValue && typeof nodeValue === "string") {
    const postMatch = nodeValue.trim().match(POST_REGEX);
    if (postMatch && WHITE_LIST.includes(postMatch[1].replace(/^www\./, ""))) {
      const tag = postMatch[2];
      const { author, permlink } = addressedPost(postMatch[3].replace("@", ""), postMatch[4]);
      if (!tag || !/^[a-z0-9_-]+$/i.test(tag)) return;
      if (!isValidUsername(author)) return;
      if (!isValidPermlink(permlink)) return;
      const attrs = forApp ? `data-tag="${tag}" data-author="${author}" data-permlink="${permlink}" class="markdown-post-link"` : `class="markdown-post-link" href="/@${author}/${permlink}"`;
      const doc2 = DOMParser.parseFromString(
        `<a ${attrs}>/@${author}/${permlink}</a>`,
        "text/html"
      );
      const replaceNode = doc2.body?.firstChild || doc2.firstChild;
      if (replaceNode) {
        node.parentNode.replaceChild(replaceNode, node);
      }
    }
  }
}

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
    first ??= src;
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

// src/methods/traverse.method.ts
var MAX_TRAVERSE_DEPTH = 2e3;
function flattenToText(node) {
  if (node.nodeType !== 1) return;
  const text3 = node.textContent || "";
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
  if (text3 && node.ownerDocument) {
    node.appendChild(node.ownerDocument.createTextNode(text3));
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

// src/methods/clean-reply.method.ts
function cleanReply(s) {
  const pre = s ? s.replace(
    /(^|\n)-{3,}[ \t]*\n+(?=[^\n]*(?:originally posted through \[scrobble\.life|\*posted via lumen)|[ \t]*▶\uFE0F?[ \t]*\[watch on 3speak\.tv\]\(https:\/\/3speak\.tv\/watch[^)\s]*\)[^\S\n]*(?:\n|$))/i,
    "$1"
  ) : s;
  return (pre ? pre.split("\n").filter((item) => item.toLowerCase().includes("posted using [partiko") === false).filter((item) => item.toLowerCase().includes("posted using [dapplr") === false).filter((item) => item.toLowerCase().includes("posted using [leofinance") === false).filter((item) => item.toLowerCase().includes("posted via [neoxian") === false).filter((item) => item.toLowerCase().includes("posted using [neoxian") === false).filter((item) => item.toLowerCase().includes("posted via [first context") === false).filter((item) => item.toLowerCase().includes("posted with [stemgeeks") === false).filter((item) => item.toLowerCase().includes("posted using [bilpcoin") === false).filter((item) => item.toLowerCase().includes("posted using [inleo") === false).filter((item) => item.toLowerCase().includes("posted using [sportstalksocial]") === false).filter((item) => item.toLowerCase().includes("<center><sub>[posted using aeneas.blog") === false).filter((item) => item.toLowerCase().includes("<center><sub>posted via [proofofbrain.io") === false).filter((item) => item.toLowerCase().includes("<center>posted on [hypnochain") === false).filter((item) => item.toLowerCase().includes("<center><sub>posted via [weedcash.network") === false).filter((item) => item.toLowerCase().includes("<center>posted on [naturalmedicine.io") === false).filter((item) => item.toLowerCase().includes("<center><sub>posted via [musicforlife.io") === false).filter((item) => item.toLowerCase().includes("if the truvvl embed is unsupported by your current frontend, click this link to view this story") === false).filter((item) => item.toLowerCase().includes("<center><em>posted from truvvl") === false).filter((item) => item.toLowerCase().includes('view this post <a href="https://travelfeed.io/') === false).filter((item) => item.toLowerCase().includes("read this post on travelfeed.io for the best experience") === false).filter((item) => item.toLowerCase().includes('posted via <a href="https://www.dporn.co/"') === false).filter((item) => item.toLowerCase().includes("\u25B6\uFE0F [watch on 3speak](https://3speak") === false).filter((item) => item.toLowerCase().includes("<sup><sub>posted via [inji.com]") === false).filter((item) => item.toLowerCase().includes("view this post on [liketu]") === false).filter((item) => {
    const l = item.toLowerCase();
    return !(l.includes("posted from liketu speak") && l.includes("auto-transcrib"));
  }).filter((item) => item.toLowerCase().includes("originally posted through [scrobble.life") === false).filter((item) => item.toLowerCase().includes("*posted via lumen") === false).filter((item) => item.toLowerCase().includes("<sub>posted via [hivesuite](") === false).filter((item) => !/^\s*<sub>\[via hivesuite\]\(https:\/\/hivesuite\.app\/[^)\s]*\)<\/sub>\s*$/i.test(item)).filter((item) => !/^[ \t]*▶\uFE0F?[ \t]*\[watch on 3speak\.tv\]\(https:\/\/3speak\.tv\/watch[^)\s]*\)\s*$/i.test(item)).filter((item) => item.toLowerCase().includes('view this post <a href="https://travelfeed.com/') === false).filter((item) => {
    const l = item.toLowerCase();
    return !(l.includes("_posted from liketu clips") && l.includes("short video, trimmed"));
  }).filter((item) => !/^[ \t]*(?:<sub>[ \t]*)?(?:posted[ \t]+)?\[via inbox\]\([^)\s]+\)(?:[ \t]*<\/sub>)?[ \t\r]*$/i.test(item)).filter((item) => item.toLowerCase().includes("<sub>[via apps from](") === false).join("\n") : "").replace('Posted via <a href="https://d.buzz" data-link="promote-link">D.Buzz</a>', "").replace('<div class="pull-right"><a href="/@hive.engage">![](https://i.imgur.com/XsrNmcl.png)</a></div>', "").replace('<div><a href="https://engage.hivechain.app">![](https://i.imgur.com/XsrNmcl.png)</a></div>', "").replace(`<div class="text-center"><img src="https://cdn.steemitimages.com/DQmNp6YwAm2qwquALZw8PdcovDorwaBSFuxQ38TrYziGT6b/A-20.png"><a href="https://bit.ly/actifit-app"><img src="https://cdn.steemitimages.com/DQmQqfpSmcQtfrHAtzfBtVccXwUL9vKNgZJ2j93m8WNjizw/l5.png"></a><a href="https://bit.ly/actifit-ios"><img src="https://cdn.steemitimages.com/DQmbWy8KzKT1UvCvznUTaFPw6wBUcyLtBT5XL9wdbB7Hfmn/l6.png"></a></div>`, "");
}

// src/methods/strip-author-markers.method.ts
var ELEMENT_NODE = 1;
function normalizeElement(el) {
  const attrs = Array.from(el.attributes);
  const seen = /* @__PURE__ */ new Set();
  for (const attr2 of attrs) {
    const name = attr2.name;
    if (!VALID_ATTRIBUTE_NAME.test(name)) {
      el.removeAttributeNode(attr2);
      continue;
    }
    const lower = name.toLowerCase();
    if (seen.has(lower) || RENDER_HELPER_DATA_ATTRIBUTES.has(lower)) {
      seen.add(lower);
      el.removeAttributeNode(attr2);
      continue;
    }
    seen.add(lower);
    let value = attr2.value;
    if (lower === "class") {
      value = authorClasses(value);
      if (!value) {
        el.removeAttributeNode(attr2);
        continue;
      }
    }
    if (name !== lower) {
      el.removeAttributeNode(attr2);
      el.setAttribute(lower, value);
    } else if (value !== attr2.value) {
      el.setAttribute(lower, value);
    }
  }
}
function stripAuthorMarkers(doc) {
  const stack = [doc];
  while (stack.length > 0) {
    const node = stack.pop();
    const children = Array.from(node.childNodes || []);
    for (const child of children) {
      if (child.nodeType !== ELEMENT_NODE || isHiddenElement(child)) continue;
      normalizeElement(child);
      stack.push(child);
    }
  }
}

// src/methods/text-direction.ts
var DIRECTED = /[\p{L}\u200e\u200f\u061c]/u;
var RIGHT_TO_LEFT = /[\u0590-\u08ff\u200f\ufb1d-\ufdff\ufe70-\ufeff\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;
function directionOf(text3) {
  const first = DIRECTED.exec(text3);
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
        for (const block2 of waiting) block2.first = first;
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
  for (const block2 of directedBlocks(root)) {
    const { el, name, parent, first } = block2;
    const inherited = parent?.direction ?? "ltr";
    if (HEADING.test(name)) {
      const written = (el.getAttribute("dir") ?? "").toLowerCase();
      if (written) {
        block2.direction = written === "rtl" || written === "ltr" ? written : first ?? inherited;
        continue;
      }
    } else {
      el.removeAttribute("dir");
    }
    block2.direction = name === "pre" ? "ltr" : first ?? inherited;
    if (name === "li" && hasParagraph(el)) block2.direction = inherited;
    if (block2.direction !== inherited) el.setAttribute("dir", block2.direction);
  }
}
function hasParagraph(item) {
  let child = item.firstChild;
  while (child && child.nodeType !== 1) child = child.nextSibling;
  return child?.nodeName.toLowerCase() === "p";
}

// ../../node_modules/.pnpm/remarkable@2.0.1/node_modules/remarkable/dist/esm/index.js
var entities = {
  "Aacute": "\xC1",
  "aacute": "\xE1",
  "Abreve": "\u0102",
  "abreve": "\u0103",
  "ac": "\u223E",
  "acd": "\u223F",
  "acE": "\u223E\u0333",
  "Acirc": "\xC2",
  "acirc": "\xE2",
  "acute": "\xB4",
  "Acy": "\u0410",
  "acy": "\u0430",
  "AElig": "\xC6",
  "aelig": "\xE6",
  "af": "\u2061",
  "Afr": "\u{1D504}",
  "afr": "\u{1D51E}",
  "Agrave": "\xC0",
  "agrave": "\xE0",
  "alefsym": "\u2135",
  "aleph": "\u2135",
  "Alpha": "\u0391",
  "alpha": "\u03B1",
  "Amacr": "\u0100",
  "amacr": "\u0101",
  "amalg": "\u2A3F",
  "AMP": "&",
  "amp": "&",
  "And": "\u2A53",
  "and": "\u2227",
  "andand": "\u2A55",
  "andd": "\u2A5C",
  "andslope": "\u2A58",
  "andv": "\u2A5A",
  "ang": "\u2220",
  "ange": "\u29A4",
  "angle": "\u2220",
  "angmsd": "\u2221",
  "angmsdaa": "\u29A8",
  "angmsdab": "\u29A9",
  "angmsdac": "\u29AA",
  "angmsdad": "\u29AB",
  "angmsdae": "\u29AC",
  "angmsdaf": "\u29AD",
  "angmsdag": "\u29AE",
  "angmsdah": "\u29AF",
  "angrt": "\u221F",
  "angrtvb": "\u22BE",
  "angrtvbd": "\u299D",
  "angsph": "\u2222",
  "angst": "\xC5",
  "angzarr": "\u237C",
  "Aogon": "\u0104",
  "aogon": "\u0105",
  "Aopf": "\u{1D538}",
  "aopf": "\u{1D552}",
  "ap": "\u2248",
  "apacir": "\u2A6F",
  "apE": "\u2A70",
  "ape": "\u224A",
  "apid": "\u224B",
  "apos": "'",
  "ApplyFunction": "\u2061",
  "approx": "\u2248",
  "approxeq": "\u224A",
  "Aring": "\xC5",
  "aring": "\xE5",
  "Ascr": "\u{1D49C}",
  "ascr": "\u{1D4B6}",
  "Assign": "\u2254",
  "ast": "*",
  "asymp": "\u2248",
  "asympeq": "\u224D",
  "Atilde": "\xC3",
  "atilde": "\xE3",
  "Auml": "\xC4",
  "auml": "\xE4",
  "awconint": "\u2233",
  "awint": "\u2A11",
  "backcong": "\u224C",
  "backepsilon": "\u03F6",
  "backprime": "\u2035",
  "backsim": "\u223D",
  "backsimeq": "\u22CD",
  "Backslash": "\u2216",
  "Barv": "\u2AE7",
  "barvee": "\u22BD",
  "Barwed": "\u2306",
  "barwed": "\u2305",
  "barwedge": "\u2305",
  "bbrk": "\u23B5",
  "bbrktbrk": "\u23B6",
  "bcong": "\u224C",
  "Bcy": "\u0411",
  "bcy": "\u0431",
  "bdquo": "\u201E",
  "becaus": "\u2235",
  "Because": "\u2235",
  "because": "\u2235",
  "bemptyv": "\u29B0",
  "bepsi": "\u03F6",
  "bernou": "\u212C",
  "Bernoullis": "\u212C",
  "Beta": "\u0392",
  "beta": "\u03B2",
  "beth": "\u2136",
  "between": "\u226C",
  "Bfr": "\u{1D505}",
  "bfr": "\u{1D51F}",
  "bigcap": "\u22C2",
  "bigcirc": "\u25EF",
  "bigcup": "\u22C3",
  "bigodot": "\u2A00",
  "bigoplus": "\u2A01",
  "bigotimes": "\u2A02",
  "bigsqcup": "\u2A06",
  "bigstar": "\u2605",
  "bigtriangledown": "\u25BD",
  "bigtriangleup": "\u25B3",
  "biguplus": "\u2A04",
  "bigvee": "\u22C1",
  "bigwedge": "\u22C0",
  "bkarow": "\u290D",
  "blacklozenge": "\u29EB",
  "blacksquare": "\u25AA",
  "blacktriangle": "\u25B4",
  "blacktriangledown": "\u25BE",
  "blacktriangleleft": "\u25C2",
  "blacktriangleright": "\u25B8",
  "blank": "\u2423",
  "blk12": "\u2592",
  "blk14": "\u2591",
  "blk34": "\u2593",
  "block": "\u2588",
  "bne": "=\u20E5",
  "bnequiv": "\u2261\u20E5",
  "bNot": "\u2AED",
  "bnot": "\u2310",
  "Bopf": "\u{1D539}",
  "bopf": "\u{1D553}",
  "bot": "\u22A5",
  "bottom": "\u22A5",
  "bowtie": "\u22C8",
  "boxbox": "\u29C9",
  "boxDL": "\u2557",
  "boxDl": "\u2556",
  "boxdL": "\u2555",
  "boxdl": "\u2510",
  "boxDR": "\u2554",
  "boxDr": "\u2553",
  "boxdR": "\u2552",
  "boxdr": "\u250C",
  "boxH": "\u2550",
  "boxh": "\u2500",
  "boxHD": "\u2566",
  "boxHd": "\u2564",
  "boxhD": "\u2565",
  "boxhd": "\u252C",
  "boxHU": "\u2569",
  "boxHu": "\u2567",
  "boxhU": "\u2568",
  "boxhu": "\u2534",
  "boxminus": "\u229F",
  "boxplus": "\u229E",
  "boxtimes": "\u22A0",
  "boxUL": "\u255D",
  "boxUl": "\u255C",
  "boxuL": "\u255B",
  "boxul": "\u2518",
  "boxUR": "\u255A",
  "boxUr": "\u2559",
  "boxuR": "\u2558",
  "boxur": "\u2514",
  "boxV": "\u2551",
  "boxv": "\u2502",
  "boxVH": "\u256C",
  "boxVh": "\u256B",
  "boxvH": "\u256A",
  "boxvh": "\u253C",
  "boxVL": "\u2563",
  "boxVl": "\u2562",
  "boxvL": "\u2561",
  "boxvl": "\u2524",
  "boxVR": "\u2560",
  "boxVr": "\u255F",
  "boxvR": "\u255E",
  "boxvr": "\u251C",
  "bprime": "\u2035",
  "Breve": "\u02D8",
  "breve": "\u02D8",
  "brvbar": "\xA6",
  "Bscr": "\u212C",
  "bscr": "\u{1D4B7}",
  "bsemi": "\u204F",
  "bsim": "\u223D",
  "bsime": "\u22CD",
  "bsol": "\\",
  "bsolb": "\u29C5",
  "bsolhsub": "\u27C8",
  "bull": "\u2022",
  "bullet": "\u2022",
  "bump": "\u224E",
  "bumpE": "\u2AAE",
  "bumpe": "\u224F",
  "Bumpeq": "\u224E",
  "bumpeq": "\u224F",
  "Cacute": "\u0106",
  "cacute": "\u0107",
  "Cap": "\u22D2",
  "cap": "\u2229",
  "capand": "\u2A44",
  "capbrcup": "\u2A49",
  "capcap": "\u2A4B",
  "capcup": "\u2A47",
  "capdot": "\u2A40",
  "CapitalDifferentialD": "\u2145",
  "caps": "\u2229\uFE00",
  "caret": "\u2041",
  "caron": "\u02C7",
  "Cayleys": "\u212D",
  "ccaps": "\u2A4D",
  "Ccaron": "\u010C",
  "ccaron": "\u010D",
  "Ccedil": "\xC7",
  "ccedil": "\xE7",
  "Ccirc": "\u0108",
  "ccirc": "\u0109",
  "Cconint": "\u2230",
  "ccups": "\u2A4C",
  "ccupssm": "\u2A50",
  "Cdot": "\u010A",
  "cdot": "\u010B",
  "cedil": "\xB8",
  "Cedilla": "\xB8",
  "cemptyv": "\u29B2",
  "cent": "\xA2",
  "CenterDot": "\xB7",
  "centerdot": "\xB7",
  "Cfr": "\u212D",
  "cfr": "\u{1D520}",
  "CHcy": "\u0427",
  "chcy": "\u0447",
  "check": "\u2713",
  "checkmark": "\u2713",
  "Chi": "\u03A7",
  "chi": "\u03C7",
  "cir": "\u25CB",
  "circ": "\u02C6",
  "circeq": "\u2257",
  "circlearrowleft": "\u21BA",
  "circlearrowright": "\u21BB",
  "circledast": "\u229B",
  "circledcirc": "\u229A",
  "circleddash": "\u229D",
  "CircleDot": "\u2299",
  "circledR": "\xAE",
  "circledS": "\u24C8",
  "CircleMinus": "\u2296",
  "CirclePlus": "\u2295",
  "CircleTimes": "\u2297",
  "cirE": "\u29C3",
  "cire": "\u2257",
  "cirfnint": "\u2A10",
  "cirmid": "\u2AEF",
  "cirscir": "\u29C2",
  "ClockwiseContourIntegral": "\u2232",
  "CloseCurlyDoubleQuote": "\u201D",
  "CloseCurlyQuote": "\u2019",
  "clubs": "\u2663",
  "clubsuit": "\u2663",
  "Colon": "\u2237",
  "colon": ":",
  "Colone": "\u2A74",
  "colone": "\u2254",
  "coloneq": "\u2254",
  "comma": ",",
  "commat": "@",
  "comp": "\u2201",
  "compfn": "\u2218",
  "complement": "\u2201",
  "complexes": "\u2102",
  "cong": "\u2245",
  "congdot": "\u2A6D",
  "Congruent": "\u2261",
  "Conint": "\u222F",
  "conint": "\u222E",
  "ContourIntegral": "\u222E",
  "Copf": "\u2102",
  "copf": "\u{1D554}",
  "coprod": "\u2210",
  "Coproduct": "\u2210",
  "COPY": "\xA9",
  "copy": "\xA9",
  "copysr": "\u2117",
  "CounterClockwiseContourIntegral": "\u2233",
  "crarr": "\u21B5",
  "Cross": "\u2A2F",
  "cross": "\u2717",
  "Cscr": "\u{1D49E}",
  "cscr": "\u{1D4B8}",
  "csub": "\u2ACF",
  "csube": "\u2AD1",
  "csup": "\u2AD0",
  "csupe": "\u2AD2",
  "ctdot": "\u22EF",
  "cudarrl": "\u2938",
  "cudarrr": "\u2935",
  "cuepr": "\u22DE",
  "cuesc": "\u22DF",
  "cularr": "\u21B6",
  "cularrp": "\u293D",
  "Cup": "\u22D3",
  "cup": "\u222A",
  "cupbrcap": "\u2A48",
  "CupCap": "\u224D",
  "cupcap": "\u2A46",
  "cupcup": "\u2A4A",
  "cupdot": "\u228D",
  "cupor": "\u2A45",
  "cups": "\u222A\uFE00",
  "curarr": "\u21B7",
  "curarrm": "\u293C",
  "curlyeqprec": "\u22DE",
  "curlyeqsucc": "\u22DF",
  "curlyvee": "\u22CE",
  "curlywedge": "\u22CF",
  "curren": "\xA4",
  "curvearrowleft": "\u21B6",
  "curvearrowright": "\u21B7",
  "cuvee": "\u22CE",
  "cuwed": "\u22CF",
  "cwconint": "\u2232",
  "cwint": "\u2231",
  "cylcty": "\u232D",
  "Dagger": "\u2021",
  "dagger": "\u2020",
  "daleth": "\u2138",
  "Darr": "\u21A1",
  "dArr": "\u21D3",
  "darr": "\u2193",
  "dash": "\u2010",
  "Dashv": "\u2AE4",
  "dashv": "\u22A3",
  "dbkarow": "\u290F",
  "dblac": "\u02DD",
  "Dcaron": "\u010E",
  "dcaron": "\u010F",
  "Dcy": "\u0414",
  "dcy": "\u0434",
  "DD": "\u2145",
  "dd": "\u2146",
  "ddagger": "\u2021",
  "ddarr": "\u21CA",
  "DDotrahd": "\u2911",
  "ddotseq": "\u2A77",
  "deg": "\xB0",
  "Del": "\u2207",
  "Delta": "\u0394",
  "delta": "\u03B4",
  "demptyv": "\u29B1",
  "dfisht": "\u297F",
  "Dfr": "\u{1D507}",
  "dfr": "\u{1D521}",
  "dHar": "\u2965",
  "dharl": "\u21C3",
  "dharr": "\u21C2",
  "DiacriticalAcute": "\xB4",
  "DiacriticalDot": "\u02D9",
  "DiacriticalDoubleAcute": "\u02DD",
  "DiacriticalGrave": "`",
  "DiacriticalTilde": "\u02DC",
  "diam": "\u22C4",
  "Diamond": "\u22C4",
  "diamond": "\u22C4",
  "diamondsuit": "\u2666",
  "diams": "\u2666",
  "die": "\xA8",
  "DifferentialD": "\u2146",
  "digamma": "\u03DD",
  "disin": "\u22F2",
  "div": "\xF7",
  "divide": "\xF7",
  "divideontimes": "\u22C7",
  "divonx": "\u22C7",
  "DJcy": "\u0402",
  "djcy": "\u0452",
  "dlcorn": "\u231E",
  "dlcrop": "\u230D",
  "dollar": "$",
  "Dopf": "\u{1D53B}",
  "dopf": "\u{1D555}",
  "Dot": "\xA8",
  "dot": "\u02D9",
  "DotDot": "\u20DC",
  "doteq": "\u2250",
  "doteqdot": "\u2251",
  "DotEqual": "\u2250",
  "dotminus": "\u2238",
  "dotplus": "\u2214",
  "dotsquare": "\u22A1",
  "doublebarwedge": "\u2306",
  "DoubleContourIntegral": "\u222F",
  "DoubleDot": "\xA8",
  "DoubleDownArrow": "\u21D3",
  "DoubleLeftArrow": "\u21D0",
  "DoubleLeftRightArrow": "\u21D4",
  "DoubleLeftTee": "\u2AE4",
  "DoubleLongLeftArrow": "\u27F8",
  "DoubleLongLeftRightArrow": "\u27FA",
  "DoubleLongRightArrow": "\u27F9",
  "DoubleRightArrow": "\u21D2",
  "DoubleRightTee": "\u22A8",
  "DoubleUpArrow": "\u21D1",
  "DoubleUpDownArrow": "\u21D5",
  "DoubleVerticalBar": "\u2225",
  "DownArrow": "\u2193",
  "Downarrow": "\u21D3",
  "downarrow": "\u2193",
  "DownArrowBar": "\u2913",
  "DownArrowUpArrow": "\u21F5",
  "DownBreve": "\u0311",
  "downdownarrows": "\u21CA",
  "downharpoonleft": "\u21C3",
  "downharpoonright": "\u21C2",
  "DownLeftRightVector": "\u2950",
  "DownLeftTeeVector": "\u295E",
  "DownLeftVector": "\u21BD",
  "DownLeftVectorBar": "\u2956",
  "DownRightTeeVector": "\u295F",
  "DownRightVector": "\u21C1",
  "DownRightVectorBar": "\u2957",
  "DownTee": "\u22A4",
  "DownTeeArrow": "\u21A7",
  "drbkarow": "\u2910",
  "drcorn": "\u231F",
  "drcrop": "\u230C",
  "Dscr": "\u{1D49F}",
  "dscr": "\u{1D4B9}",
  "DScy": "\u0405",
  "dscy": "\u0455",
  "dsol": "\u29F6",
  "Dstrok": "\u0110",
  "dstrok": "\u0111",
  "dtdot": "\u22F1",
  "dtri": "\u25BF",
  "dtrif": "\u25BE",
  "duarr": "\u21F5",
  "duhar": "\u296F",
  "dwangle": "\u29A6",
  "DZcy": "\u040F",
  "dzcy": "\u045F",
  "dzigrarr": "\u27FF",
  "Eacute": "\xC9",
  "eacute": "\xE9",
  "easter": "\u2A6E",
  "Ecaron": "\u011A",
  "ecaron": "\u011B",
  "ecir": "\u2256",
  "Ecirc": "\xCA",
  "ecirc": "\xEA",
  "ecolon": "\u2255",
  "Ecy": "\u042D",
  "ecy": "\u044D",
  "eDDot": "\u2A77",
  "Edot": "\u0116",
  "eDot": "\u2251",
  "edot": "\u0117",
  "ee": "\u2147",
  "efDot": "\u2252",
  "Efr": "\u{1D508}",
  "efr": "\u{1D522}",
  "eg": "\u2A9A",
  "Egrave": "\xC8",
  "egrave": "\xE8",
  "egs": "\u2A96",
  "egsdot": "\u2A98",
  "el": "\u2A99",
  "Element": "\u2208",
  "elinters": "\u23E7",
  "ell": "\u2113",
  "els": "\u2A95",
  "elsdot": "\u2A97",
  "Emacr": "\u0112",
  "emacr": "\u0113",
  "empty": "\u2205",
  "emptyset": "\u2205",
  "EmptySmallSquare": "\u25FB",
  "emptyv": "\u2205",
  "EmptyVerySmallSquare": "\u25AB",
  "emsp": "\u2003",
  "emsp13": "\u2004",
  "emsp14": "\u2005",
  "ENG": "\u014A",
  "eng": "\u014B",
  "ensp": "\u2002",
  "Eogon": "\u0118",
  "eogon": "\u0119",
  "Eopf": "\u{1D53C}",
  "eopf": "\u{1D556}",
  "epar": "\u22D5",
  "eparsl": "\u29E3",
  "eplus": "\u2A71",
  "epsi": "\u03B5",
  "Epsilon": "\u0395",
  "epsilon": "\u03B5",
  "epsiv": "\u03F5",
  "eqcirc": "\u2256",
  "eqcolon": "\u2255",
  "eqsim": "\u2242",
  "eqslantgtr": "\u2A96",
  "eqslantless": "\u2A95",
  "Equal": "\u2A75",
  "equals": "=",
  "EqualTilde": "\u2242",
  "equest": "\u225F",
  "Equilibrium": "\u21CC",
  "equiv": "\u2261",
  "equivDD": "\u2A78",
  "eqvparsl": "\u29E5",
  "erarr": "\u2971",
  "erDot": "\u2253",
  "Escr": "\u2130",
  "escr": "\u212F",
  "esdot": "\u2250",
  "Esim": "\u2A73",
  "esim": "\u2242",
  "Eta": "\u0397",
  "eta": "\u03B7",
  "ETH": "\xD0",
  "eth": "\xF0",
  "Euml": "\xCB",
  "euml": "\xEB",
  "euro": "\u20AC",
  "excl": "!",
  "exist": "\u2203",
  "Exists": "\u2203",
  "expectation": "\u2130",
  "ExponentialE": "\u2147",
  "exponentiale": "\u2147",
  "fallingdotseq": "\u2252",
  "Fcy": "\u0424",
  "fcy": "\u0444",
  "female": "\u2640",
  "ffilig": "\uFB03",
  "fflig": "\uFB00",
  "ffllig": "\uFB04",
  "Ffr": "\u{1D509}",
  "ffr": "\u{1D523}",
  "filig": "\uFB01",
  "FilledSmallSquare": "\u25FC",
  "FilledVerySmallSquare": "\u25AA",
  "fjlig": "fj",
  "flat": "\u266D",
  "fllig": "\uFB02",
  "fltns": "\u25B1",
  "fnof": "\u0192",
  "Fopf": "\u{1D53D}",
  "fopf": "\u{1D557}",
  "ForAll": "\u2200",
  "forall": "\u2200",
  "fork": "\u22D4",
  "forkv": "\u2AD9",
  "Fouriertrf": "\u2131",
  "fpartint": "\u2A0D",
  "frac12": "\xBD",
  "frac13": "\u2153",
  "frac14": "\xBC",
  "frac15": "\u2155",
  "frac16": "\u2159",
  "frac18": "\u215B",
  "frac23": "\u2154",
  "frac25": "\u2156",
  "frac34": "\xBE",
  "frac35": "\u2157",
  "frac38": "\u215C",
  "frac45": "\u2158",
  "frac56": "\u215A",
  "frac58": "\u215D",
  "frac78": "\u215E",
  "frasl": "\u2044",
  "frown": "\u2322",
  "Fscr": "\u2131",
  "fscr": "\u{1D4BB}",
  "gacute": "\u01F5",
  "Gamma": "\u0393",
  "gamma": "\u03B3",
  "Gammad": "\u03DC",
  "gammad": "\u03DD",
  "gap": "\u2A86",
  "Gbreve": "\u011E",
  "gbreve": "\u011F",
  "Gcedil": "\u0122",
  "Gcirc": "\u011C",
  "gcirc": "\u011D",
  "Gcy": "\u0413",
  "gcy": "\u0433",
  "Gdot": "\u0120",
  "gdot": "\u0121",
  "gE": "\u2267",
  "ge": "\u2265",
  "gEl": "\u2A8C",
  "gel": "\u22DB",
  "geq": "\u2265",
  "geqq": "\u2267",
  "geqslant": "\u2A7E",
  "ges": "\u2A7E",
  "gescc": "\u2AA9",
  "gesdot": "\u2A80",
  "gesdoto": "\u2A82",
  "gesdotol": "\u2A84",
  "gesl": "\u22DB\uFE00",
  "gesles": "\u2A94",
  "Gfr": "\u{1D50A}",
  "gfr": "\u{1D524}",
  "Gg": "\u22D9",
  "gg": "\u226B",
  "ggg": "\u22D9",
  "gimel": "\u2137",
  "GJcy": "\u0403",
  "gjcy": "\u0453",
  "gl": "\u2277",
  "gla": "\u2AA5",
  "glE": "\u2A92",
  "glj": "\u2AA4",
  "gnap": "\u2A8A",
  "gnapprox": "\u2A8A",
  "gnE": "\u2269",
  "gne": "\u2A88",
  "gneq": "\u2A88",
  "gneqq": "\u2269",
  "gnsim": "\u22E7",
  "Gopf": "\u{1D53E}",
  "gopf": "\u{1D558}",
  "grave": "`",
  "GreaterEqual": "\u2265",
  "GreaterEqualLess": "\u22DB",
  "GreaterFullEqual": "\u2267",
  "GreaterGreater": "\u2AA2",
  "GreaterLess": "\u2277",
  "GreaterSlantEqual": "\u2A7E",
  "GreaterTilde": "\u2273",
  "Gscr": "\u{1D4A2}",
  "gscr": "\u210A",
  "gsim": "\u2273",
  "gsime": "\u2A8E",
  "gsiml": "\u2A90",
  "GT": ">",
  "Gt": "\u226B",
  "gt": ">",
  "gtcc": "\u2AA7",
  "gtcir": "\u2A7A",
  "gtdot": "\u22D7",
  "gtlPar": "\u2995",
  "gtquest": "\u2A7C",
  "gtrapprox": "\u2A86",
  "gtrarr": "\u2978",
  "gtrdot": "\u22D7",
  "gtreqless": "\u22DB",
  "gtreqqless": "\u2A8C",
  "gtrless": "\u2277",
  "gtrsim": "\u2273",
  "gvertneqq": "\u2269\uFE00",
  "gvnE": "\u2269\uFE00",
  "Hacek": "\u02C7",
  "hairsp": "\u200A",
  "half": "\xBD",
  "hamilt": "\u210B",
  "HARDcy": "\u042A",
  "hardcy": "\u044A",
  "hArr": "\u21D4",
  "harr": "\u2194",
  "harrcir": "\u2948",
  "harrw": "\u21AD",
  "Hat": "^",
  "hbar": "\u210F",
  "Hcirc": "\u0124",
  "hcirc": "\u0125",
  "hearts": "\u2665",
  "heartsuit": "\u2665",
  "hellip": "\u2026",
  "hercon": "\u22B9",
  "Hfr": "\u210C",
  "hfr": "\u{1D525}",
  "HilbertSpace": "\u210B",
  "hksearow": "\u2925",
  "hkswarow": "\u2926",
  "hoarr": "\u21FF",
  "homtht": "\u223B",
  "hookleftarrow": "\u21A9",
  "hookrightarrow": "\u21AA",
  "Hopf": "\u210D",
  "hopf": "\u{1D559}",
  "horbar": "\u2015",
  "HorizontalLine": "\u2500",
  "Hscr": "\u210B",
  "hscr": "\u{1D4BD}",
  "hslash": "\u210F",
  "Hstrok": "\u0126",
  "hstrok": "\u0127",
  "HumpDownHump": "\u224E",
  "HumpEqual": "\u224F",
  "hybull": "\u2043",
  "hyphen": "\u2010",
  "Iacute": "\xCD",
  "iacute": "\xED",
  "ic": "\u2063",
  "Icirc": "\xCE",
  "icirc": "\xEE",
  "Icy": "\u0418",
  "icy": "\u0438",
  "Idot": "\u0130",
  "IEcy": "\u0415",
  "iecy": "\u0435",
  "iexcl": "\xA1",
  "iff": "\u21D4",
  "Ifr": "\u2111",
  "ifr": "\u{1D526}",
  "Igrave": "\xCC",
  "igrave": "\xEC",
  "ii": "\u2148",
  "iiiint": "\u2A0C",
  "iiint": "\u222D",
  "iinfin": "\u29DC",
  "iiota": "\u2129",
  "IJlig": "\u0132",
  "ijlig": "\u0133",
  "Im": "\u2111",
  "Imacr": "\u012A",
  "imacr": "\u012B",
  "image": "\u2111",
  "ImaginaryI": "\u2148",
  "imagline": "\u2110",
  "imagpart": "\u2111",
  "imath": "\u0131",
  "imof": "\u22B7",
  "imped": "\u01B5",
  "Implies": "\u21D2",
  "in": "\u2208",
  "incare": "\u2105",
  "infin": "\u221E",
  "infintie": "\u29DD",
  "inodot": "\u0131",
  "Int": "\u222C",
  "int": "\u222B",
  "intcal": "\u22BA",
  "integers": "\u2124",
  "Integral": "\u222B",
  "intercal": "\u22BA",
  "Intersection": "\u22C2",
  "intlarhk": "\u2A17",
  "intprod": "\u2A3C",
  "InvisibleComma": "\u2063",
  "InvisibleTimes": "\u2062",
  "IOcy": "\u0401",
  "iocy": "\u0451",
  "Iogon": "\u012E",
  "iogon": "\u012F",
  "Iopf": "\u{1D540}",
  "iopf": "\u{1D55A}",
  "Iota": "\u0399",
  "iota": "\u03B9",
  "iprod": "\u2A3C",
  "iquest": "\xBF",
  "Iscr": "\u2110",
  "iscr": "\u{1D4BE}",
  "isin": "\u2208",
  "isindot": "\u22F5",
  "isinE": "\u22F9",
  "isins": "\u22F4",
  "isinsv": "\u22F3",
  "isinv": "\u2208",
  "it": "\u2062",
  "Itilde": "\u0128",
  "itilde": "\u0129",
  "Iukcy": "\u0406",
  "iukcy": "\u0456",
  "Iuml": "\xCF",
  "iuml": "\xEF",
  "Jcirc": "\u0134",
  "jcirc": "\u0135",
  "Jcy": "\u0419",
  "jcy": "\u0439",
  "Jfr": "\u{1D50D}",
  "jfr": "\u{1D527}",
  "jmath": "\u0237",
  "Jopf": "\u{1D541}",
  "jopf": "\u{1D55B}",
  "Jscr": "\u{1D4A5}",
  "jscr": "\u{1D4BF}",
  "Jsercy": "\u0408",
  "jsercy": "\u0458",
  "Jukcy": "\u0404",
  "jukcy": "\u0454",
  "Kappa": "\u039A",
  "kappa": "\u03BA",
  "kappav": "\u03F0",
  "Kcedil": "\u0136",
  "kcedil": "\u0137",
  "Kcy": "\u041A",
  "kcy": "\u043A",
  "Kfr": "\u{1D50E}",
  "kfr": "\u{1D528}",
  "kgreen": "\u0138",
  "KHcy": "\u0425",
  "khcy": "\u0445",
  "KJcy": "\u040C",
  "kjcy": "\u045C",
  "Kopf": "\u{1D542}",
  "kopf": "\u{1D55C}",
  "Kscr": "\u{1D4A6}",
  "kscr": "\u{1D4C0}",
  "lAarr": "\u21DA",
  "Lacute": "\u0139",
  "lacute": "\u013A",
  "laemptyv": "\u29B4",
  "lagran": "\u2112",
  "Lambda": "\u039B",
  "lambda": "\u03BB",
  "Lang": "\u27EA",
  "lang": "\u27E8",
  "langd": "\u2991",
  "langle": "\u27E8",
  "lap": "\u2A85",
  "Laplacetrf": "\u2112",
  "laquo": "\xAB",
  "Larr": "\u219E",
  "lArr": "\u21D0",
  "larr": "\u2190",
  "larrb": "\u21E4",
  "larrbfs": "\u291F",
  "larrfs": "\u291D",
  "larrhk": "\u21A9",
  "larrlp": "\u21AB",
  "larrpl": "\u2939",
  "larrsim": "\u2973",
  "larrtl": "\u21A2",
  "lat": "\u2AAB",
  "lAtail": "\u291B",
  "latail": "\u2919",
  "late": "\u2AAD",
  "lates": "\u2AAD\uFE00",
  "lBarr": "\u290E",
  "lbarr": "\u290C",
  "lbbrk": "\u2772",
  "lbrace": "{",
  "lbrack": "[",
  "lbrke": "\u298B",
  "lbrksld": "\u298F",
  "lbrkslu": "\u298D",
  "Lcaron": "\u013D",
  "lcaron": "\u013E",
  "Lcedil": "\u013B",
  "lcedil": "\u013C",
  "lceil": "\u2308",
  "lcub": "{",
  "Lcy": "\u041B",
  "lcy": "\u043B",
  "ldca": "\u2936",
  "ldquo": "\u201C",
  "ldquor": "\u201E",
  "ldrdhar": "\u2967",
  "ldrushar": "\u294B",
  "ldsh": "\u21B2",
  "lE": "\u2266",
  "le": "\u2264",
  "LeftAngleBracket": "\u27E8",
  "LeftArrow": "\u2190",
  "Leftarrow": "\u21D0",
  "leftarrow": "\u2190",
  "LeftArrowBar": "\u21E4",
  "LeftArrowRightArrow": "\u21C6",
  "leftarrowtail": "\u21A2",
  "LeftCeiling": "\u2308",
  "LeftDoubleBracket": "\u27E6",
  "LeftDownTeeVector": "\u2961",
  "LeftDownVector": "\u21C3",
  "LeftDownVectorBar": "\u2959",
  "LeftFloor": "\u230A",
  "leftharpoondown": "\u21BD",
  "leftharpoonup": "\u21BC",
  "leftleftarrows": "\u21C7",
  "LeftRightArrow": "\u2194",
  "Leftrightarrow": "\u21D4",
  "leftrightarrow": "\u2194",
  "leftrightarrows": "\u21C6",
  "leftrightharpoons": "\u21CB",
  "leftrightsquigarrow": "\u21AD",
  "LeftRightVector": "\u294E",
  "LeftTee": "\u22A3",
  "LeftTeeArrow": "\u21A4",
  "LeftTeeVector": "\u295A",
  "leftthreetimes": "\u22CB",
  "LeftTriangle": "\u22B2",
  "LeftTriangleBar": "\u29CF",
  "LeftTriangleEqual": "\u22B4",
  "LeftUpDownVector": "\u2951",
  "LeftUpTeeVector": "\u2960",
  "LeftUpVector": "\u21BF",
  "LeftUpVectorBar": "\u2958",
  "LeftVector": "\u21BC",
  "LeftVectorBar": "\u2952",
  "lEg": "\u2A8B",
  "leg": "\u22DA",
  "leq": "\u2264",
  "leqq": "\u2266",
  "leqslant": "\u2A7D",
  "les": "\u2A7D",
  "lescc": "\u2AA8",
  "lesdot": "\u2A7F",
  "lesdoto": "\u2A81",
  "lesdotor": "\u2A83",
  "lesg": "\u22DA\uFE00",
  "lesges": "\u2A93",
  "lessapprox": "\u2A85",
  "lessdot": "\u22D6",
  "lesseqgtr": "\u22DA",
  "lesseqqgtr": "\u2A8B",
  "LessEqualGreater": "\u22DA",
  "LessFullEqual": "\u2266",
  "LessGreater": "\u2276",
  "lessgtr": "\u2276",
  "LessLess": "\u2AA1",
  "lesssim": "\u2272",
  "LessSlantEqual": "\u2A7D",
  "LessTilde": "\u2272",
  "lfisht": "\u297C",
  "lfloor": "\u230A",
  "Lfr": "\u{1D50F}",
  "lfr": "\u{1D529}",
  "lg": "\u2276",
  "lgE": "\u2A91",
  "lHar": "\u2962",
  "lhard": "\u21BD",
  "lharu": "\u21BC",
  "lharul": "\u296A",
  "lhblk": "\u2584",
  "LJcy": "\u0409",
  "ljcy": "\u0459",
  "Ll": "\u22D8",
  "ll": "\u226A",
  "llarr": "\u21C7",
  "llcorner": "\u231E",
  "Lleftarrow": "\u21DA",
  "llhard": "\u296B",
  "lltri": "\u25FA",
  "Lmidot": "\u013F",
  "lmidot": "\u0140",
  "lmoust": "\u23B0",
  "lmoustache": "\u23B0",
  "lnap": "\u2A89",
  "lnapprox": "\u2A89",
  "lnE": "\u2268",
  "lne": "\u2A87",
  "lneq": "\u2A87",
  "lneqq": "\u2268",
  "lnsim": "\u22E6",
  "loang": "\u27EC",
  "loarr": "\u21FD",
  "lobrk": "\u27E6",
  "LongLeftArrow": "\u27F5",
  "Longleftarrow": "\u27F8",
  "longleftarrow": "\u27F5",
  "LongLeftRightArrow": "\u27F7",
  "Longleftrightarrow": "\u27FA",
  "longleftrightarrow": "\u27F7",
  "longmapsto": "\u27FC",
  "LongRightArrow": "\u27F6",
  "Longrightarrow": "\u27F9",
  "longrightarrow": "\u27F6",
  "looparrowleft": "\u21AB",
  "looparrowright": "\u21AC",
  "lopar": "\u2985",
  "Lopf": "\u{1D543}",
  "lopf": "\u{1D55D}",
  "loplus": "\u2A2D",
  "lotimes": "\u2A34",
  "lowast": "\u2217",
  "lowbar": "_",
  "LowerLeftArrow": "\u2199",
  "LowerRightArrow": "\u2198",
  "loz": "\u25CA",
  "lozenge": "\u25CA",
  "lozf": "\u29EB",
  "lpar": "(",
  "lparlt": "\u2993",
  "lrarr": "\u21C6",
  "lrcorner": "\u231F",
  "lrhar": "\u21CB",
  "lrhard": "\u296D",
  "lrm": "\u200E",
  "lrtri": "\u22BF",
  "lsaquo": "\u2039",
  "Lscr": "\u2112",
  "lscr": "\u{1D4C1}",
  "Lsh": "\u21B0",
  "lsh": "\u21B0",
  "lsim": "\u2272",
  "lsime": "\u2A8D",
  "lsimg": "\u2A8F",
  "lsqb": "[",
  "lsquo": "\u2018",
  "lsquor": "\u201A",
  "Lstrok": "\u0141",
  "lstrok": "\u0142",
  "LT": "<",
  "Lt": "\u226A",
  "lt": "<",
  "ltcc": "\u2AA6",
  "ltcir": "\u2A79",
  "ltdot": "\u22D6",
  "lthree": "\u22CB",
  "ltimes": "\u22C9",
  "ltlarr": "\u2976",
  "ltquest": "\u2A7B",
  "ltri": "\u25C3",
  "ltrie": "\u22B4",
  "ltrif": "\u25C2",
  "ltrPar": "\u2996",
  "lurdshar": "\u294A",
  "luruhar": "\u2966",
  "lvertneqq": "\u2268\uFE00",
  "lvnE": "\u2268\uFE00",
  "macr": "\xAF",
  "male": "\u2642",
  "malt": "\u2720",
  "maltese": "\u2720",
  "Map": "\u2905",
  "map": "\u21A6",
  "mapsto": "\u21A6",
  "mapstodown": "\u21A7",
  "mapstoleft": "\u21A4",
  "mapstoup": "\u21A5",
  "marker": "\u25AE",
  "mcomma": "\u2A29",
  "Mcy": "\u041C",
  "mcy": "\u043C",
  "mdash": "\u2014",
  "mDDot": "\u223A",
  "measuredangle": "\u2221",
  "MediumSpace": "\u205F",
  "Mellintrf": "\u2133",
  "Mfr": "\u{1D510}",
  "mfr": "\u{1D52A}",
  "mho": "\u2127",
  "micro": "\xB5",
  "mid": "\u2223",
  "midast": "*",
  "midcir": "\u2AF0",
  "middot": "\xB7",
  "minus": "\u2212",
  "minusb": "\u229F",
  "minusd": "\u2238",
  "minusdu": "\u2A2A",
  "MinusPlus": "\u2213",
  "mlcp": "\u2ADB",
  "mldr": "\u2026",
  "mnplus": "\u2213",
  "models": "\u22A7",
  "Mopf": "\u{1D544}",
  "mopf": "\u{1D55E}",
  "mp": "\u2213",
  "Mscr": "\u2133",
  "mscr": "\u{1D4C2}",
  "mstpos": "\u223E",
  "Mu": "\u039C",
  "mu": "\u03BC",
  "multimap": "\u22B8",
  "mumap": "\u22B8",
  "nabla": "\u2207",
  "Nacute": "\u0143",
  "nacute": "\u0144",
  "nang": "\u2220\u20D2",
  "nap": "\u2249",
  "napE": "\u2A70\u0338",
  "napid": "\u224B\u0338",
  "napos": "\u0149",
  "napprox": "\u2249",
  "natur": "\u266E",
  "natural": "\u266E",
  "naturals": "\u2115",
  "nbsp": "\xA0",
  "nbump": "\u224E\u0338",
  "nbumpe": "\u224F\u0338",
  "ncap": "\u2A43",
  "Ncaron": "\u0147",
  "ncaron": "\u0148",
  "Ncedil": "\u0145",
  "ncedil": "\u0146",
  "ncong": "\u2247",
  "ncongdot": "\u2A6D\u0338",
  "ncup": "\u2A42",
  "Ncy": "\u041D",
  "ncy": "\u043D",
  "ndash": "\u2013",
  "ne": "\u2260",
  "nearhk": "\u2924",
  "neArr": "\u21D7",
  "nearr": "\u2197",
  "nearrow": "\u2197",
  "nedot": "\u2250\u0338",
  "NegativeMediumSpace": "\u200B",
  "NegativeThickSpace": "\u200B",
  "NegativeThinSpace": "\u200B",
  "NegativeVeryThinSpace": "\u200B",
  "nequiv": "\u2262",
  "nesear": "\u2928",
  "nesim": "\u2242\u0338",
  "NestedGreaterGreater": "\u226B",
  "NestedLessLess": "\u226A",
  "NewLine": "\n",
  "nexist": "\u2204",
  "nexists": "\u2204",
  "Nfr": "\u{1D511}",
  "nfr": "\u{1D52B}",
  "ngE": "\u2267\u0338",
  "nge": "\u2271",
  "ngeq": "\u2271",
  "ngeqq": "\u2267\u0338",
  "ngeqslant": "\u2A7E\u0338",
  "nges": "\u2A7E\u0338",
  "nGg": "\u22D9\u0338",
  "ngsim": "\u2275",
  "nGt": "\u226B\u20D2",
  "ngt": "\u226F",
  "ngtr": "\u226F",
  "nGtv": "\u226B\u0338",
  "nhArr": "\u21CE",
  "nharr": "\u21AE",
  "nhpar": "\u2AF2",
  "ni": "\u220B",
  "nis": "\u22FC",
  "nisd": "\u22FA",
  "niv": "\u220B",
  "NJcy": "\u040A",
  "njcy": "\u045A",
  "nlArr": "\u21CD",
  "nlarr": "\u219A",
  "nldr": "\u2025",
  "nlE": "\u2266\u0338",
  "nle": "\u2270",
  "nLeftarrow": "\u21CD",
  "nleftarrow": "\u219A",
  "nLeftrightarrow": "\u21CE",
  "nleftrightarrow": "\u21AE",
  "nleq": "\u2270",
  "nleqq": "\u2266\u0338",
  "nleqslant": "\u2A7D\u0338",
  "nles": "\u2A7D\u0338",
  "nless": "\u226E",
  "nLl": "\u22D8\u0338",
  "nlsim": "\u2274",
  "nLt": "\u226A\u20D2",
  "nlt": "\u226E",
  "nltri": "\u22EA",
  "nltrie": "\u22EC",
  "nLtv": "\u226A\u0338",
  "nmid": "\u2224",
  "NoBreak": "\u2060",
  "NonBreakingSpace": "\xA0",
  "Nopf": "\u2115",
  "nopf": "\u{1D55F}",
  "Not": "\u2AEC",
  "not": "\xAC",
  "NotCongruent": "\u2262",
  "NotCupCap": "\u226D",
  "NotDoubleVerticalBar": "\u2226",
  "NotElement": "\u2209",
  "NotEqual": "\u2260",
  "NotEqualTilde": "\u2242\u0338",
  "NotExists": "\u2204",
  "NotGreater": "\u226F",
  "NotGreaterEqual": "\u2271",
  "NotGreaterFullEqual": "\u2267\u0338",
  "NotGreaterGreater": "\u226B\u0338",
  "NotGreaterLess": "\u2279",
  "NotGreaterSlantEqual": "\u2A7E\u0338",
  "NotGreaterTilde": "\u2275",
  "NotHumpDownHump": "\u224E\u0338",
  "NotHumpEqual": "\u224F\u0338",
  "notin": "\u2209",
  "notindot": "\u22F5\u0338",
  "notinE": "\u22F9\u0338",
  "notinva": "\u2209",
  "notinvb": "\u22F7",
  "notinvc": "\u22F6",
  "NotLeftTriangle": "\u22EA",
  "NotLeftTriangleBar": "\u29CF\u0338",
  "NotLeftTriangleEqual": "\u22EC",
  "NotLess": "\u226E",
  "NotLessEqual": "\u2270",
  "NotLessGreater": "\u2278",
  "NotLessLess": "\u226A\u0338",
  "NotLessSlantEqual": "\u2A7D\u0338",
  "NotLessTilde": "\u2274",
  "NotNestedGreaterGreater": "\u2AA2\u0338",
  "NotNestedLessLess": "\u2AA1\u0338",
  "notni": "\u220C",
  "notniva": "\u220C",
  "notnivb": "\u22FE",
  "notnivc": "\u22FD",
  "NotPrecedes": "\u2280",
  "NotPrecedesEqual": "\u2AAF\u0338",
  "NotPrecedesSlantEqual": "\u22E0",
  "NotReverseElement": "\u220C",
  "NotRightTriangle": "\u22EB",
  "NotRightTriangleBar": "\u29D0\u0338",
  "NotRightTriangleEqual": "\u22ED",
  "NotSquareSubset": "\u228F\u0338",
  "NotSquareSubsetEqual": "\u22E2",
  "NotSquareSuperset": "\u2290\u0338",
  "NotSquareSupersetEqual": "\u22E3",
  "NotSubset": "\u2282\u20D2",
  "NotSubsetEqual": "\u2288",
  "NotSucceeds": "\u2281",
  "NotSucceedsEqual": "\u2AB0\u0338",
  "NotSucceedsSlantEqual": "\u22E1",
  "NotSucceedsTilde": "\u227F\u0338",
  "NotSuperset": "\u2283\u20D2",
  "NotSupersetEqual": "\u2289",
  "NotTilde": "\u2241",
  "NotTildeEqual": "\u2244",
  "NotTildeFullEqual": "\u2247",
  "NotTildeTilde": "\u2249",
  "NotVerticalBar": "\u2224",
  "npar": "\u2226",
  "nparallel": "\u2226",
  "nparsl": "\u2AFD\u20E5",
  "npart": "\u2202\u0338",
  "npolint": "\u2A14",
  "npr": "\u2280",
  "nprcue": "\u22E0",
  "npre": "\u2AAF\u0338",
  "nprec": "\u2280",
  "npreceq": "\u2AAF\u0338",
  "nrArr": "\u21CF",
  "nrarr": "\u219B",
  "nrarrc": "\u2933\u0338",
  "nrarrw": "\u219D\u0338",
  "nRightarrow": "\u21CF",
  "nrightarrow": "\u219B",
  "nrtri": "\u22EB",
  "nrtrie": "\u22ED",
  "nsc": "\u2281",
  "nsccue": "\u22E1",
  "nsce": "\u2AB0\u0338",
  "Nscr": "\u{1D4A9}",
  "nscr": "\u{1D4C3}",
  "nshortmid": "\u2224",
  "nshortparallel": "\u2226",
  "nsim": "\u2241",
  "nsime": "\u2244",
  "nsimeq": "\u2244",
  "nsmid": "\u2224",
  "nspar": "\u2226",
  "nsqsube": "\u22E2",
  "nsqsupe": "\u22E3",
  "nsub": "\u2284",
  "nsubE": "\u2AC5\u0338",
  "nsube": "\u2288",
  "nsubset": "\u2282\u20D2",
  "nsubseteq": "\u2288",
  "nsubseteqq": "\u2AC5\u0338",
  "nsucc": "\u2281",
  "nsucceq": "\u2AB0\u0338",
  "nsup": "\u2285",
  "nsupE": "\u2AC6\u0338",
  "nsupe": "\u2289",
  "nsupset": "\u2283\u20D2",
  "nsupseteq": "\u2289",
  "nsupseteqq": "\u2AC6\u0338",
  "ntgl": "\u2279",
  "Ntilde": "\xD1",
  "ntilde": "\xF1",
  "ntlg": "\u2278",
  "ntriangleleft": "\u22EA",
  "ntrianglelefteq": "\u22EC",
  "ntriangleright": "\u22EB",
  "ntrianglerighteq": "\u22ED",
  "Nu": "\u039D",
  "nu": "\u03BD",
  "num": "#",
  "numero": "\u2116",
  "numsp": "\u2007",
  "nvap": "\u224D\u20D2",
  "nVDash": "\u22AF",
  "nVdash": "\u22AE",
  "nvDash": "\u22AD",
  "nvdash": "\u22AC",
  "nvge": "\u2265\u20D2",
  "nvgt": ">\u20D2",
  "nvHarr": "\u2904",
  "nvinfin": "\u29DE",
  "nvlArr": "\u2902",
  "nvle": "\u2264\u20D2",
  "nvlt": "<\u20D2",
  "nvltrie": "\u22B4\u20D2",
  "nvrArr": "\u2903",
  "nvrtrie": "\u22B5\u20D2",
  "nvsim": "\u223C\u20D2",
  "nwarhk": "\u2923",
  "nwArr": "\u21D6",
  "nwarr": "\u2196",
  "nwarrow": "\u2196",
  "nwnear": "\u2927",
  "Oacute": "\xD3",
  "oacute": "\xF3",
  "oast": "\u229B",
  "ocir": "\u229A",
  "Ocirc": "\xD4",
  "ocirc": "\xF4",
  "Ocy": "\u041E",
  "ocy": "\u043E",
  "odash": "\u229D",
  "Odblac": "\u0150",
  "odblac": "\u0151",
  "odiv": "\u2A38",
  "odot": "\u2299",
  "odsold": "\u29BC",
  "OElig": "\u0152",
  "oelig": "\u0153",
  "ofcir": "\u29BF",
  "Ofr": "\u{1D512}",
  "ofr": "\u{1D52C}",
  "ogon": "\u02DB",
  "Ograve": "\xD2",
  "ograve": "\xF2",
  "ogt": "\u29C1",
  "ohbar": "\u29B5",
  "ohm": "\u03A9",
  "oint": "\u222E",
  "olarr": "\u21BA",
  "olcir": "\u29BE",
  "olcross": "\u29BB",
  "oline": "\u203E",
  "olt": "\u29C0",
  "Omacr": "\u014C",
  "omacr": "\u014D",
  "Omega": "\u03A9",
  "omega": "\u03C9",
  "Omicron": "\u039F",
  "omicron": "\u03BF",
  "omid": "\u29B6",
  "ominus": "\u2296",
  "Oopf": "\u{1D546}",
  "oopf": "\u{1D560}",
  "opar": "\u29B7",
  "OpenCurlyDoubleQuote": "\u201C",
  "OpenCurlyQuote": "\u2018",
  "operp": "\u29B9",
  "oplus": "\u2295",
  "Or": "\u2A54",
  "or": "\u2228",
  "orarr": "\u21BB",
  "ord": "\u2A5D",
  "order": "\u2134",
  "orderof": "\u2134",
  "ordf": "\xAA",
  "ordm": "\xBA",
  "origof": "\u22B6",
  "oror": "\u2A56",
  "orslope": "\u2A57",
  "orv": "\u2A5B",
  "oS": "\u24C8",
  "Oscr": "\u{1D4AA}",
  "oscr": "\u2134",
  "Oslash": "\xD8",
  "oslash": "\xF8",
  "osol": "\u2298",
  "Otilde": "\xD5",
  "otilde": "\xF5",
  "Otimes": "\u2A37",
  "otimes": "\u2297",
  "otimesas": "\u2A36",
  "Ouml": "\xD6",
  "ouml": "\xF6",
  "ovbar": "\u233D",
  "OverBar": "\u203E",
  "OverBrace": "\u23DE",
  "OverBracket": "\u23B4",
  "OverParenthesis": "\u23DC",
  "par": "\u2225",
  "para": "\xB6",
  "parallel": "\u2225",
  "parsim": "\u2AF3",
  "parsl": "\u2AFD",
  "part": "\u2202",
  "PartialD": "\u2202",
  "Pcy": "\u041F",
  "pcy": "\u043F",
  "percnt": "%",
  "period": ".",
  "permil": "\u2030",
  "perp": "\u22A5",
  "pertenk": "\u2031",
  "Pfr": "\u{1D513}",
  "pfr": "\u{1D52D}",
  "Phi": "\u03A6",
  "phi": "\u03C6",
  "phiv": "\u03D5",
  "phmmat": "\u2133",
  "phone": "\u260E",
  "Pi": "\u03A0",
  "pi": "\u03C0",
  "pitchfork": "\u22D4",
  "piv": "\u03D6",
  "planck": "\u210F",
  "planckh": "\u210E",
  "plankv": "\u210F",
  "plus": "+",
  "plusacir": "\u2A23",
  "plusb": "\u229E",
  "pluscir": "\u2A22",
  "plusdo": "\u2214",
  "plusdu": "\u2A25",
  "pluse": "\u2A72",
  "PlusMinus": "\xB1",
  "plusmn": "\xB1",
  "plussim": "\u2A26",
  "plustwo": "\u2A27",
  "pm": "\xB1",
  "Poincareplane": "\u210C",
  "pointint": "\u2A15",
  "Popf": "\u2119",
  "popf": "\u{1D561}",
  "pound": "\xA3",
  "Pr": "\u2ABB",
  "pr": "\u227A",
  "prap": "\u2AB7",
  "prcue": "\u227C",
  "prE": "\u2AB3",
  "pre": "\u2AAF",
  "prec": "\u227A",
  "precapprox": "\u2AB7",
  "preccurlyeq": "\u227C",
  "Precedes": "\u227A",
  "PrecedesEqual": "\u2AAF",
  "PrecedesSlantEqual": "\u227C",
  "PrecedesTilde": "\u227E",
  "preceq": "\u2AAF",
  "precnapprox": "\u2AB9",
  "precneqq": "\u2AB5",
  "precnsim": "\u22E8",
  "precsim": "\u227E",
  "Prime": "\u2033",
  "prime": "\u2032",
  "primes": "\u2119",
  "prnap": "\u2AB9",
  "prnE": "\u2AB5",
  "prnsim": "\u22E8",
  "prod": "\u220F",
  "Product": "\u220F",
  "profalar": "\u232E",
  "profline": "\u2312",
  "profsurf": "\u2313",
  "prop": "\u221D",
  "Proportion": "\u2237",
  "Proportional": "\u221D",
  "propto": "\u221D",
  "prsim": "\u227E",
  "prurel": "\u22B0",
  "Pscr": "\u{1D4AB}",
  "pscr": "\u{1D4C5}",
  "Psi": "\u03A8",
  "psi": "\u03C8",
  "puncsp": "\u2008",
  "Qfr": "\u{1D514}",
  "qfr": "\u{1D52E}",
  "qint": "\u2A0C",
  "Qopf": "\u211A",
  "qopf": "\u{1D562}",
  "qprime": "\u2057",
  "Qscr": "\u{1D4AC}",
  "qscr": "\u{1D4C6}",
  "quaternions": "\u210D",
  "quatint": "\u2A16",
  "quest": "?",
  "questeq": "\u225F",
  "QUOT": '"',
  "quot": '"',
  "rAarr": "\u21DB",
  "race": "\u223D\u0331",
  "Racute": "\u0154",
  "racute": "\u0155",
  "radic": "\u221A",
  "raemptyv": "\u29B3",
  "Rang": "\u27EB",
  "rang": "\u27E9",
  "rangd": "\u2992",
  "range": "\u29A5",
  "rangle": "\u27E9",
  "raquo": "\xBB",
  "Rarr": "\u21A0",
  "rArr": "\u21D2",
  "rarr": "\u2192",
  "rarrap": "\u2975",
  "rarrb": "\u21E5",
  "rarrbfs": "\u2920",
  "rarrc": "\u2933",
  "rarrfs": "\u291E",
  "rarrhk": "\u21AA",
  "rarrlp": "\u21AC",
  "rarrpl": "\u2945",
  "rarrsim": "\u2974",
  "Rarrtl": "\u2916",
  "rarrtl": "\u21A3",
  "rarrw": "\u219D",
  "rAtail": "\u291C",
  "ratail": "\u291A",
  "ratio": "\u2236",
  "rationals": "\u211A",
  "RBarr": "\u2910",
  "rBarr": "\u290F",
  "rbarr": "\u290D",
  "rbbrk": "\u2773",
  "rbrace": "}",
  "rbrack": "]",
  "rbrke": "\u298C",
  "rbrksld": "\u298E",
  "rbrkslu": "\u2990",
  "Rcaron": "\u0158",
  "rcaron": "\u0159",
  "Rcedil": "\u0156",
  "rcedil": "\u0157",
  "rceil": "\u2309",
  "rcub": "}",
  "Rcy": "\u0420",
  "rcy": "\u0440",
  "rdca": "\u2937",
  "rdldhar": "\u2969",
  "rdquo": "\u201D",
  "rdquor": "\u201D",
  "rdsh": "\u21B3",
  "Re": "\u211C",
  "real": "\u211C",
  "realine": "\u211B",
  "realpart": "\u211C",
  "reals": "\u211D",
  "rect": "\u25AD",
  "REG": "\xAE",
  "reg": "\xAE",
  "ReverseElement": "\u220B",
  "ReverseEquilibrium": "\u21CB",
  "ReverseUpEquilibrium": "\u296F",
  "rfisht": "\u297D",
  "rfloor": "\u230B",
  "Rfr": "\u211C",
  "rfr": "\u{1D52F}",
  "rHar": "\u2964",
  "rhard": "\u21C1",
  "rharu": "\u21C0",
  "rharul": "\u296C",
  "Rho": "\u03A1",
  "rho": "\u03C1",
  "rhov": "\u03F1",
  "RightAngleBracket": "\u27E9",
  "RightArrow": "\u2192",
  "Rightarrow": "\u21D2",
  "rightarrow": "\u2192",
  "RightArrowBar": "\u21E5",
  "RightArrowLeftArrow": "\u21C4",
  "rightarrowtail": "\u21A3",
  "RightCeiling": "\u2309",
  "RightDoubleBracket": "\u27E7",
  "RightDownTeeVector": "\u295D",
  "RightDownVector": "\u21C2",
  "RightDownVectorBar": "\u2955",
  "RightFloor": "\u230B",
  "rightharpoondown": "\u21C1",
  "rightharpoonup": "\u21C0",
  "rightleftarrows": "\u21C4",
  "rightleftharpoons": "\u21CC",
  "rightrightarrows": "\u21C9",
  "rightsquigarrow": "\u219D",
  "RightTee": "\u22A2",
  "RightTeeArrow": "\u21A6",
  "RightTeeVector": "\u295B",
  "rightthreetimes": "\u22CC",
  "RightTriangle": "\u22B3",
  "RightTriangleBar": "\u29D0",
  "RightTriangleEqual": "\u22B5",
  "RightUpDownVector": "\u294F",
  "RightUpTeeVector": "\u295C",
  "RightUpVector": "\u21BE",
  "RightUpVectorBar": "\u2954",
  "RightVector": "\u21C0",
  "RightVectorBar": "\u2953",
  "ring": "\u02DA",
  "risingdotseq": "\u2253",
  "rlarr": "\u21C4",
  "rlhar": "\u21CC",
  "rlm": "\u200F",
  "rmoust": "\u23B1",
  "rmoustache": "\u23B1",
  "rnmid": "\u2AEE",
  "roang": "\u27ED",
  "roarr": "\u21FE",
  "robrk": "\u27E7",
  "ropar": "\u2986",
  "Ropf": "\u211D",
  "ropf": "\u{1D563}",
  "roplus": "\u2A2E",
  "rotimes": "\u2A35",
  "RoundImplies": "\u2970",
  "rpar": ")",
  "rpargt": "\u2994",
  "rppolint": "\u2A12",
  "rrarr": "\u21C9",
  "Rrightarrow": "\u21DB",
  "rsaquo": "\u203A",
  "Rscr": "\u211B",
  "rscr": "\u{1D4C7}",
  "Rsh": "\u21B1",
  "rsh": "\u21B1",
  "rsqb": "]",
  "rsquo": "\u2019",
  "rsquor": "\u2019",
  "rthree": "\u22CC",
  "rtimes": "\u22CA",
  "rtri": "\u25B9",
  "rtrie": "\u22B5",
  "rtrif": "\u25B8",
  "rtriltri": "\u29CE",
  "RuleDelayed": "\u29F4",
  "ruluhar": "\u2968",
  "rx": "\u211E",
  "Sacute": "\u015A",
  "sacute": "\u015B",
  "sbquo": "\u201A",
  "Sc": "\u2ABC",
  "sc": "\u227B",
  "scap": "\u2AB8",
  "Scaron": "\u0160",
  "scaron": "\u0161",
  "sccue": "\u227D",
  "scE": "\u2AB4",
  "sce": "\u2AB0",
  "Scedil": "\u015E",
  "scedil": "\u015F",
  "Scirc": "\u015C",
  "scirc": "\u015D",
  "scnap": "\u2ABA",
  "scnE": "\u2AB6",
  "scnsim": "\u22E9",
  "scpolint": "\u2A13",
  "scsim": "\u227F",
  "Scy": "\u0421",
  "scy": "\u0441",
  "sdot": "\u22C5",
  "sdotb": "\u22A1",
  "sdote": "\u2A66",
  "searhk": "\u2925",
  "seArr": "\u21D8",
  "searr": "\u2198",
  "searrow": "\u2198",
  "sect": "\xA7",
  "semi": ";",
  "seswar": "\u2929",
  "setminus": "\u2216",
  "setmn": "\u2216",
  "sext": "\u2736",
  "Sfr": "\u{1D516}",
  "sfr": "\u{1D530}",
  "sfrown": "\u2322",
  "sharp": "\u266F",
  "SHCHcy": "\u0429",
  "shchcy": "\u0449",
  "SHcy": "\u0428",
  "shcy": "\u0448",
  "ShortDownArrow": "\u2193",
  "ShortLeftArrow": "\u2190",
  "shortmid": "\u2223",
  "shortparallel": "\u2225",
  "ShortRightArrow": "\u2192",
  "ShortUpArrow": "\u2191",
  "shy": "\xAD",
  "Sigma": "\u03A3",
  "sigma": "\u03C3",
  "sigmaf": "\u03C2",
  "sigmav": "\u03C2",
  "sim": "\u223C",
  "simdot": "\u2A6A",
  "sime": "\u2243",
  "simeq": "\u2243",
  "simg": "\u2A9E",
  "simgE": "\u2AA0",
  "siml": "\u2A9D",
  "simlE": "\u2A9F",
  "simne": "\u2246",
  "simplus": "\u2A24",
  "simrarr": "\u2972",
  "slarr": "\u2190",
  "SmallCircle": "\u2218",
  "smallsetminus": "\u2216",
  "smashp": "\u2A33",
  "smeparsl": "\u29E4",
  "smid": "\u2223",
  "smile": "\u2323",
  "smt": "\u2AAA",
  "smte": "\u2AAC",
  "smtes": "\u2AAC\uFE00",
  "SOFTcy": "\u042C",
  "softcy": "\u044C",
  "sol": "/",
  "solb": "\u29C4",
  "solbar": "\u233F",
  "Sopf": "\u{1D54A}",
  "sopf": "\u{1D564}",
  "spades": "\u2660",
  "spadesuit": "\u2660",
  "spar": "\u2225",
  "sqcap": "\u2293",
  "sqcaps": "\u2293\uFE00",
  "sqcup": "\u2294",
  "sqcups": "\u2294\uFE00",
  "Sqrt": "\u221A",
  "sqsub": "\u228F",
  "sqsube": "\u2291",
  "sqsubset": "\u228F",
  "sqsubseteq": "\u2291",
  "sqsup": "\u2290",
  "sqsupe": "\u2292",
  "sqsupset": "\u2290",
  "sqsupseteq": "\u2292",
  "squ": "\u25A1",
  "Square": "\u25A1",
  "square": "\u25A1",
  "SquareIntersection": "\u2293",
  "SquareSubset": "\u228F",
  "SquareSubsetEqual": "\u2291",
  "SquareSuperset": "\u2290",
  "SquareSupersetEqual": "\u2292",
  "SquareUnion": "\u2294",
  "squarf": "\u25AA",
  "squf": "\u25AA",
  "srarr": "\u2192",
  "Sscr": "\u{1D4AE}",
  "sscr": "\u{1D4C8}",
  "ssetmn": "\u2216",
  "ssmile": "\u2323",
  "sstarf": "\u22C6",
  "Star": "\u22C6",
  "star": "\u2606",
  "starf": "\u2605",
  "straightepsilon": "\u03F5",
  "straightphi": "\u03D5",
  "strns": "\xAF",
  "Sub": "\u22D0",
  "sub": "\u2282",
  "subdot": "\u2ABD",
  "subE": "\u2AC5",
  "sube": "\u2286",
  "subedot": "\u2AC3",
  "submult": "\u2AC1",
  "subnE": "\u2ACB",
  "subne": "\u228A",
  "subplus": "\u2ABF",
  "subrarr": "\u2979",
  "Subset": "\u22D0",
  "subset": "\u2282",
  "subseteq": "\u2286",
  "subseteqq": "\u2AC5",
  "SubsetEqual": "\u2286",
  "subsetneq": "\u228A",
  "subsetneqq": "\u2ACB",
  "subsim": "\u2AC7",
  "subsub": "\u2AD5",
  "subsup": "\u2AD3",
  "succ": "\u227B",
  "succapprox": "\u2AB8",
  "succcurlyeq": "\u227D",
  "Succeeds": "\u227B",
  "SucceedsEqual": "\u2AB0",
  "SucceedsSlantEqual": "\u227D",
  "SucceedsTilde": "\u227F",
  "succeq": "\u2AB0",
  "succnapprox": "\u2ABA",
  "succneqq": "\u2AB6",
  "succnsim": "\u22E9",
  "succsim": "\u227F",
  "SuchThat": "\u220B",
  "Sum": "\u2211",
  "sum": "\u2211",
  "sung": "\u266A",
  "Sup": "\u22D1",
  "sup": "\u2283",
  "sup1": "\xB9",
  "sup2": "\xB2",
  "sup3": "\xB3",
  "supdot": "\u2ABE",
  "supdsub": "\u2AD8",
  "supE": "\u2AC6",
  "supe": "\u2287",
  "supedot": "\u2AC4",
  "Superset": "\u2283",
  "SupersetEqual": "\u2287",
  "suphsol": "\u27C9",
  "suphsub": "\u2AD7",
  "suplarr": "\u297B",
  "supmult": "\u2AC2",
  "supnE": "\u2ACC",
  "supne": "\u228B",
  "supplus": "\u2AC0",
  "Supset": "\u22D1",
  "supset": "\u2283",
  "supseteq": "\u2287",
  "supseteqq": "\u2AC6",
  "supsetneq": "\u228B",
  "supsetneqq": "\u2ACC",
  "supsim": "\u2AC8",
  "supsub": "\u2AD4",
  "supsup": "\u2AD6",
  "swarhk": "\u2926",
  "swArr": "\u21D9",
  "swarr": "\u2199",
  "swarrow": "\u2199",
  "swnwar": "\u292A",
  "szlig": "\xDF",
  "Tab": "	",
  "target": "\u2316",
  "Tau": "\u03A4",
  "tau": "\u03C4",
  "tbrk": "\u23B4",
  "Tcaron": "\u0164",
  "tcaron": "\u0165",
  "Tcedil": "\u0162",
  "tcedil": "\u0163",
  "Tcy": "\u0422",
  "tcy": "\u0442",
  "tdot": "\u20DB",
  "telrec": "\u2315",
  "Tfr": "\u{1D517}",
  "tfr": "\u{1D531}",
  "there4": "\u2234",
  "Therefore": "\u2234",
  "therefore": "\u2234",
  "Theta": "\u0398",
  "theta": "\u03B8",
  "thetasym": "\u03D1",
  "thetav": "\u03D1",
  "thickapprox": "\u2248",
  "thicksim": "\u223C",
  "ThickSpace": "\u205F\u200A",
  "thinsp": "\u2009",
  "ThinSpace": "\u2009",
  "thkap": "\u2248",
  "thksim": "\u223C",
  "THORN": "\xDE",
  "thorn": "\xFE",
  "Tilde": "\u223C",
  "tilde": "\u02DC",
  "TildeEqual": "\u2243",
  "TildeFullEqual": "\u2245",
  "TildeTilde": "\u2248",
  "times": "\xD7",
  "timesb": "\u22A0",
  "timesbar": "\u2A31",
  "timesd": "\u2A30",
  "tint": "\u222D",
  "toea": "\u2928",
  "top": "\u22A4",
  "topbot": "\u2336",
  "topcir": "\u2AF1",
  "Topf": "\u{1D54B}",
  "topf": "\u{1D565}",
  "topfork": "\u2ADA",
  "tosa": "\u2929",
  "tprime": "\u2034",
  "TRADE": "\u2122",
  "trade": "\u2122",
  "triangle": "\u25B5",
  "triangledown": "\u25BF",
  "triangleleft": "\u25C3",
  "trianglelefteq": "\u22B4",
  "triangleq": "\u225C",
  "triangleright": "\u25B9",
  "trianglerighteq": "\u22B5",
  "tridot": "\u25EC",
  "trie": "\u225C",
  "triminus": "\u2A3A",
  "TripleDot": "\u20DB",
  "triplus": "\u2A39",
  "trisb": "\u29CD",
  "tritime": "\u2A3B",
  "trpezium": "\u23E2",
  "Tscr": "\u{1D4AF}",
  "tscr": "\u{1D4C9}",
  "TScy": "\u0426",
  "tscy": "\u0446",
  "TSHcy": "\u040B",
  "tshcy": "\u045B",
  "Tstrok": "\u0166",
  "tstrok": "\u0167",
  "twixt": "\u226C",
  "twoheadleftarrow": "\u219E",
  "twoheadrightarrow": "\u21A0",
  "Uacute": "\xDA",
  "uacute": "\xFA",
  "Uarr": "\u219F",
  "uArr": "\u21D1",
  "uarr": "\u2191",
  "Uarrocir": "\u2949",
  "Ubrcy": "\u040E",
  "ubrcy": "\u045E",
  "Ubreve": "\u016C",
  "ubreve": "\u016D",
  "Ucirc": "\xDB",
  "ucirc": "\xFB",
  "Ucy": "\u0423",
  "ucy": "\u0443",
  "udarr": "\u21C5",
  "Udblac": "\u0170",
  "udblac": "\u0171",
  "udhar": "\u296E",
  "ufisht": "\u297E",
  "Ufr": "\u{1D518}",
  "ufr": "\u{1D532}",
  "Ugrave": "\xD9",
  "ugrave": "\xF9",
  "uHar": "\u2963",
  "uharl": "\u21BF",
  "uharr": "\u21BE",
  "uhblk": "\u2580",
  "ulcorn": "\u231C",
  "ulcorner": "\u231C",
  "ulcrop": "\u230F",
  "ultri": "\u25F8",
  "Umacr": "\u016A",
  "umacr": "\u016B",
  "uml": "\xA8",
  "UnderBar": "_",
  "UnderBrace": "\u23DF",
  "UnderBracket": "\u23B5",
  "UnderParenthesis": "\u23DD",
  "Union": "\u22C3",
  "UnionPlus": "\u228E",
  "Uogon": "\u0172",
  "uogon": "\u0173",
  "Uopf": "\u{1D54C}",
  "uopf": "\u{1D566}",
  "UpArrow": "\u2191",
  "Uparrow": "\u21D1",
  "uparrow": "\u2191",
  "UpArrowBar": "\u2912",
  "UpArrowDownArrow": "\u21C5",
  "UpDownArrow": "\u2195",
  "Updownarrow": "\u21D5",
  "updownarrow": "\u2195",
  "UpEquilibrium": "\u296E",
  "upharpoonleft": "\u21BF",
  "upharpoonright": "\u21BE",
  "uplus": "\u228E",
  "UpperLeftArrow": "\u2196",
  "UpperRightArrow": "\u2197",
  "Upsi": "\u03D2",
  "upsi": "\u03C5",
  "upsih": "\u03D2",
  "Upsilon": "\u03A5",
  "upsilon": "\u03C5",
  "UpTee": "\u22A5",
  "UpTeeArrow": "\u21A5",
  "upuparrows": "\u21C8",
  "urcorn": "\u231D",
  "urcorner": "\u231D",
  "urcrop": "\u230E",
  "Uring": "\u016E",
  "uring": "\u016F",
  "urtri": "\u25F9",
  "Uscr": "\u{1D4B0}",
  "uscr": "\u{1D4CA}",
  "utdot": "\u22F0",
  "Utilde": "\u0168",
  "utilde": "\u0169",
  "utri": "\u25B5",
  "utrif": "\u25B4",
  "uuarr": "\u21C8",
  "Uuml": "\xDC",
  "uuml": "\xFC",
  "uwangle": "\u29A7",
  "vangrt": "\u299C",
  "varepsilon": "\u03F5",
  "varkappa": "\u03F0",
  "varnothing": "\u2205",
  "varphi": "\u03D5",
  "varpi": "\u03D6",
  "varpropto": "\u221D",
  "vArr": "\u21D5",
  "varr": "\u2195",
  "varrho": "\u03F1",
  "varsigma": "\u03C2",
  "varsubsetneq": "\u228A\uFE00",
  "varsubsetneqq": "\u2ACB\uFE00",
  "varsupsetneq": "\u228B\uFE00",
  "varsupsetneqq": "\u2ACC\uFE00",
  "vartheta": "\u03D1",
  "vartriangleleft": "\u22B2",
  "vartriangleright": "\u22B3",
  "Vbar": "\u2AEB",
  "vBar": "\u2AE8",
  "vBarv": "\u2AE9",
  "Vcy": "\u0412",
  "vcy": "\u0432",
  "VDash": "\u22AB",
  "Vdash": "\u22A9",
  "vDash": "\u22A8",
  "vdash": "\u22A2",
  "Vdashl": "\u2AE6",
  "Vee": "\u22C1",
  "vee": "\u2228",
  "veebar": "\u22BB",
  "veeeq": "\u225A",
  "vellip": "\u22EE",
  "Verbar": "\u2016",
  "verbar": "|",
  "Vert": "\u2016",
  "vert": "|",
  "VerticalBar": "\u2223",
  "VerticalLine": "|",
  "VerticalSeparator": "\u2758",
  "VerticalTilde": "\u2240",
  "VeryThinSpace": "\u200A",
  "Vfr": "\u{1D519}",
  "vfr": "\u{1D533}",
  "vltri": "\u22B2",
  "vnsub": "\u2282\u20D2",
  "vnsup": "\u2283\u20D2",
  "Vopf": "\u{1D54D}",
  "vopf": "\u{1D567}",
  "vprop": "\u221D",
  "vrtri": "\u22B3",
  "Vscr": "\u{1D4B1}",
  "vscr": "\u{1D4CB}",
  "vsubnE": "\u2ACB\uFE00",
  "vsubne": "\u228A\uFE00",
  "vsupnE": "\u2ACC\uFE00",
  "vsupne": "\u228B\uFE00",
  "Vvdash": "\u22AA",
  "vzigzag": "\u299A",
  "Wcirc": "\u0174",
  "wcirc": "\u0175",
  "wedbar": "\u2A5F",
  "Wedge": "\u22C0",
  "wedge": "\u2227",
  "wedgeq": "\u2259",
  "weierp": "\u2118",
  "Wfr": "\u{1D51A}",
  "wfr": "\u{1D534}",
  "Wopf": "\u{1D54E}",
  "wopf": "\u{1D568}",
  "wp": "\u2118",
  "wr": "\u2240",
  "wreath": "\u2240",
  "Wscr": "\u{1D4B2}",
  "wscr": "\u{1D4CC}",
  "xcap": "\u22C2",
  "xcirc": "\u25EF",
  "xcup": "\u22C3",
  "xdtri": "\u25BD",
  "Xfr": "\u{1D51B}",
  "xfr": "\u{1D535}",
  "xhArr": "\u27FA",
  "xharr": "\u27F7",
  "Xi": "\u039E",
  "xi": "\u03BE",
  "xlArr": "\u27F8",
  "xlarr": "\u27F5",
  "xmap": "\u27FC",
  "xnis": "\u22FB",
  "xodot": "\u2A00",
  "Xopf": "\u{1D54F}",
  "xopf": "\u{1D569}",
  "xoplus": "\u2A01",
  "xotime": "\u2A02",
  "xrArr": "\u27F9",
  "xrarr": "\u27F6",
  "Xscr": "\u{1D4B3}",
  "xscr": "\u{1D4CD}",
  "xsqcup": "\u2A06",
  "xuplus": "\u2A04",
  "xutri": "\u25B3",
  "xvee": "\u22C1",
  "xwedge": "\u22C0",
  "Yacute": "\xDD",
  "yacute": "\xFD",
  "YAcy": "\u042F",
  "yacy": "\u044F",
  "Ycirc": "\u0176",
  "ycirc": "\u0177",
  "Ycy": "\u042B",
  "ycy": "\u044B",
  "yen": "\xA5",
  "Yfr": "\u{1D51C}",
  "yfr": "\u{1D536}",
  "YIcy": "\u0407",
  "yicy": "\u0457",
  "Yopf": "\u{1D550}",
  "yopf": "\u{1D56A}",
  "Yscr": "\u{1D4B4}",
  "yscr": "\u{1D4CE}",
  "YUcy": "\u042E",
  "yucy": "\u044E",
  "Yuml": "\u0178",
  "yuml": "\xFF",
  "Zacute": "\u0179",
  "zacute": "\u017A",
  "Zcaron": "\u017D",
  "zcaron": "\u017E",
  "Zcy": "\u0417",
  "zcy": "\u0437",
  "Zdot": "\u017B",
  "zdot": "\u017C",
  "zeetrf": "\u2128",
  "ZeroWidthSpace": "\u200B",
  "Zeta": "\u0396",
  "zeta": "\u03B6",
  "Zfr": "\u2128",
  "zfr": "\u{1D537}",
  "ZHcy": "\u0416",
  "zhcy": "\u0436",
  "zigrarr": "\u21DD",
  "Zopf": "\u2124",
  "zopf": "\u{1D56B}",
  "Zscr": "\u{1D4B5}",
  "zscr": "\u{1D4CF}",
  "zwj": "\u200D",
  "zwnj": "\u200C"
};
var hasOwn = Object.prototype.hasOwnProperty;
function has(object, key) {
  return object ? hasOwn.call(object, key) : false;
}
function decodeEntity(name) {
  if (has(entities, name)) {
    return entities[name];
  } else {
    return name;
  }
}
function typeOf(obj) {
  return Object.prototype.toString.call(obj);
}
function isString(obj) {
  return typeOf(obj) === "[object String]";
}
var hasOwn$1 = Object.prototype.hasOwnProperty;
function has$1(object, key) {
  return object ? hasOwn$1.call(object, key) : false;
}
function assign(obj) {
  var sources = [].slice.call(arguments, 1);
  sources.forEach(function(source) {
    if (!source) {
      return;
    }
    if (typeof source !== "object") {
      throw new TypeError(source + "must be object");
    }
    Object.keys(source).forEach(function(key) {
      obj[key] = source[key];
    });
  });
  return obj;
}
var UNESCAPE_MD_RE = /\\([\\!"#$%&'()*+,.\/:;<=>?@[\]^_`{|}~-])/g;
function unescapeMd(str) {
  if (str.indexOf("\\") < 0) {
    return str;
  }
  return str.replace(UNESCAPE_MD_RE, "$1");
}
function isValidEntityCode(c) {
  if (c >= 55296 && c <= 57343) {
    return false;
  }
  if (c >= 64976 && c <= 65007) {
    return false;
  }
  if ((c & 65535) === 65535 || (c & 65535) === 65534) {
    return false;
  }
  if (c >= 0 && c <= 8) {
    return false;
  }
  if (c === 11) {
    return false;
  }
  if (c >= 14 && c <= 31) {
    return false;
  }
  if (c >= 127 && c <= 159) {
    return false;
  }
  if (c > 1114111) {
    return false;
  }
  return true;
}
function fromCodePoint(c) {
  if (c > 65535) {
    c -= 65536;
    var surrogate1 = 55296 + (c >> 10), surrogate2 = 56320 + (c & 1023);
    return String.fromCharCode(surrogate1, surrogate2);
  }
  return String.fromCharCode(c);
}
var NAMED_ENTITY_RE = /&([a-z#][a-z0-9]{1,31});/gi;
var DIGITAL_ENTITY_TEST_RE = /^#((?:x[a-f0-9]{1,8}|[0-9]{1,8}))/i;
function replaceEntityPattern(match, name) {
  var code2 = 0;
  var decoded = decodeEntity(name);
  if (name !== decoded) {
    return decoded;
  } else if (name.charCodeAt(0) === 35 && DIGITAL_ENTITY_TEST_RE.test(name)) {
    code2 = name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    if (isValidEntityCode(code2)) {
      return fromCodePoint(code2);
    }
  }
  return match;
}
function replaceEntities(str) {
  if (str.indexOf("&") < 0) {
    return str;
  }
  return str.replace(NAMED_ENTITY_RE, replaceEntityPattern);
}
var HTML_ESCAPE_TEST_RE = /[&<>"]/;
var HTML_ESCAPE_REPLACE_RE = /[&<>"]/g;
var HTML_REPLACEMENTS = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;"
};
function replaceUnsafeChar(ch) {
  return HTML_REPLACEMENTS[ch];
}
function escapeHtml(str) {
  if (HTML_ESCAPE_TEST_RE.test(str)) {
    return str.replace(HTML_ESCAPE_REPLACE_RE, replaceUnsafeChar);
  }
  return str;
}
var utils = /* @__PURE__ */ Object.freeze({
  isString,
  has: has$1,
  assign,
  unescapeMd,
  isValidEntityCode,
  fromCodePoint,
  replaceEntities,
  escapeHtml
});
var rules = {};
rules.blockquote_open = function() {
  return "<blockquote>\n";
};
rules.blockquote_close = function(tokens, idx) {
  return "</blockquote>" + getBreak(tokens, idx);
};
rules.code = function(tokens, idx) {
  if (tokens[idx].block) {
    return "<pre><code>" + escapeHtml(tokens[idx].content) + "</code></pre>" + getBreak(tokens, idx);
  }
  return "<code>" + escapeHtml(tokens[idx].content) + "</code>";
};
rules.fence = function(tokens, idx, options, env, instance) {
  var token = tokens[idx];
  var langClass = "";
  var langPrefix = options.langPrefix;
  var langName = "", fences2, fenceName;
  var highlighted;
  if (token.params) {
    fences2 = token.params.split(/\s+/g);
    fenceName = fences2.join(" ");
    if (has$1(instance.rules.fence_custom, fences2[0])) {
      return instance.rules.fence_custom[fences2[0]](tokens, idx, options, env, instance);
    }
    langName = escapeHtml(replaceEntities(unescapeMd(fenceName)));
    langClass = ' class="' + langPrefix + langName + '"';
  }
  if (options.highlight) {
    highlighted = options.highlight.apply(options.highlight, [token.content].concat(fences2)) || escapeHtml(token.content);
  } else {
    highlighted = escapeHtml(token.content);
  }
  return "<pre><code" + langClass + ">" + highlighted + "</code></pre>" + getBreak(tokens, idx);
};
rules.fence_custom = {};
rules.heading_open = function(tokens, idx) {
  return "<h" + tokens[idx].hLevel + ">";
};
rules.heading_close = function(tokens, idx) {
  return "</h" + tokens[idx].hLevel + ">\n";
};
rules.hr = function(tokens, idx, options) {
  return (options.xhtmlOut ? "<hr />" : "<hr>") + getBreak(tokens, idx);
};
rules.bullet_list_open = function() {
  return "<ul>\n";
};
rules.bullet_list_close = function(tokens, idx) {
  return "</ul>" + getBreak(tokens, idx);
};
rules.list_item_open = function() {
  return "<li>";
};
rules.list_item_close = function() {
  return "</li>\n";
};
rules.ordered_list_open = function(tokens, idx) {
  var token = tokens[idx];
  var order = token.order > 1 ? ' start="' + token.order + '"' : "";
  return "<ol" + order + ">\n";
};
rules.ordered_list_close = function(tokens, idx) {
  return "</ol>" + getBreak(tokens, idx);
};
rules.paragraph_open = function(tokens, idx) {
  return tokens[idx].tight ? "" : "<p>";
};
rules.paragraph_close = function(tokens, idx) {
  var addBreak = !(tokens[idx].tight && idx && tokens[idx - 1].type === "inline" && !tokens[idx - 1].content);
  return (tokens[idx].tight ? "" : "</p>") + (addBreak ? getBreak(tokens, idx) : "");
};
rules.link_open = function(tokens, idx, options) {
  var title = tokens[idx].title ? ' title="' + escapeHtml(replaceEntities(tokens[idx].title)) + '"' : "";
  var target = options.linkTarget ? ' target="' + options.linkTarget + '"' : "";
  return '<a href="' + escapeHtml(tokens[idx].href) + '"' + title + target + ">";
};
rules.link_close = function() {
  return "</a>";
};
rules.image = function(tokens, idx, options) {
  var src = ' src="' + escapeHtml(tokens[idx].src) + '"';
  var title = tokens[idx].title ? ' title="' + escapeHtml(replaceEntities(tokens[idx].title)) + '"' : "";
  var alt = ' alt="' + (tokens[idx].alt ? escapeHtml(replaceEntities(unescapeMd(tokens[idx].alt))) : "") + '"';
  var suffix = options.xhtmlOut ? " /" : "";
  return "<img" + src + alt + title + suffix + ">";
};
rules.table_open = function() {
  return "<table>\n";
};
rules.table_close = function() {
  return "</table>\n";
};
rules.thead_open = function() {
  return "<thead>\n";
};
rules.thead_close = function() {
  return "</thead>\n";
};
rules.tbody_open = function() {
  return "<tbody>\n";
};
rules.tbody_close = function() {
  return "</tbody>\n";
};
rules.tr_open = function() {
  return "<tr>";
};
rules.tr_close = function() {
  return "</tr>\n";
};
rules.th_open = function(tokens, idx) {
  var token = tokens[idx];
  return "<th" + (token.align ? ' style="text-align:' + token.align + '"' : "") + ">";
};
rules.th_close = function() {
  return "</th>";
};
rules.td_open = function(tokens, idx) {
  var token = tokens[idx];
  return "<td" + (token.align ? ' style="text-align:' + token.align + '"' : "") + ">";
};
rules.td_close = function() {
  return "</td>";
};
rules.strong_open = function() {
  return "<strong>";
};
rules.strong_close = function() {
  return "</strong>";
};
rules.em_open = function() {
  return "<em>";
};
rules.em_close = function() {
  return "</em>";
};
rules.del_open = function() {
  return "<del>";
};
rules.del_close = function() {
  return "</del>";
};
rules.ins_open = function() {
  return "<ins>";
};
rules.ins_close = function() {
  return "</ins>";
};
rules.mark_open = function() {
  return "<mark>";
};
rules.mark_close = function() {
  return "</mark>";
};
rules.sub = function(tokens, idx) {
  return "<sub>" + escapeHtml(tokens[idx].content) + "</sub>";
};
rules.sup = function(tokens, idx) {
  return "<sup>" + escapeHtml(tokens[idx].content) + "</sup>";
};
rules.hardbreak = function(tokens, idx, options) {
  return options.xhtmlOut ? "<br />\n" : "<br>\n";
};
rules.softbreak = function(tokens, idx, options) {
  return options.breaks ? options.xhtmlOut ? "<br />\n" : "<br>\n" : "\n";
};
rules.text = function(tokens, idx) {
  return escapeHtml(tokens[idx].content);
};
rules.htmlblock = function(tokens, idx) {
  return tokens[idx].content;
};
rules.htmltag = function(tokens, idx) {
  return tokens[idx].content;
};
rules.abbr_open = function(tokens, idx) {
  return '<abbr title="' + escapeHtml(replaceEntities(tokens[idx].title)) + '">';
};
rules.abbr_close = function() {
  return "</abbr>";
};
rules.footnote_ref = function(tokens, idx) {
  var n = Number(tokens[idx].id + 1).toString();
  var id = "fnref" + n;
  if (tokens[idx].subId > 0) {
    id += ":" + tokens[idx].subId;
  }
  return '<sup class="footnote-ref"><a href="#fn' + n + '" id="' + id + '">[' + n + "]</a></sup>";
};
rules.footnote_block_open = function(tokens, idx, options) {
  var hr2 = options.xhtmlOut ? '<hr class="footnotes-sep" />\n' : '<hr class="footnotes-sep">\n';
  return hr2 + '<section class="footnotes">\n<ol class="footnotes-list">\n';
};
rules.footnote_block_close = function() {
  return "</ol>\n</section>\n";
};
rules.footnote_open = function(tokens, idx) {
  var id = Number(tokens[idx].id + 1).toString();
  return '<li id="fn' + id + '"  class="footnote-item">';
};
rules.footnote_close = function() {
  return "</li>\n";
};
rules.footnote_anchor = function(tokens, idx) {
  var n = Number(tokens[idx].id + 1).toString();
  var id = "fnref" + n;
  if (tokens[idx].subId > 0) {
    id += ":" + tokens[idx].subId;
  }
  return ' <a href="#' + id + '" class="footnote-backref">\u21A9</a>';
};
rules.dl_open = function() {
  return "<dl>\n";
};
rules.dt_open = function() {
  return "<dt>";
};
rules.dd_open = function() {
  return "<dd>";
};
rules.dl_close = function() {
  return "</dl>\n";
};
rules.dt_close = function() {
  return "</dt>\n";
};
rules.dd_close = function() {
  return "</dd>\n";
};
function nextToken(tokens, idx) {
  if (++idx >= tokens.length - 2) {
    return idx;
  }
  if (tokens[idx].type === "paragraph_open" && tokens[idx].tight && (tokens[idx + 1].type === "inline" && tokens[idx + 1].content.length === 0) && (tokens[idx + 2].type === "paragraph_close" && tokens[idx + 2].tight)) {
    return nextToken(tokens, idx + 2);
  }
  return idx;
}
var getBreak = rules.getBreak = function getBreak2(tokens, idx) {
  idx = nextToken(tokens, idx);
  if (idx < tokens.length && tokens[idx].type === "list_item_close") {
    return "";
  }
  return "\n";
};
function Renderer() {
  this.rules = assign({}, rules);
  this.getBreak = rules.getBreak;
}
Renderer.prototype.renderInline = function(tokens, options, env) {
  var _rules2 = this.rules;
  var len = tokens.length, i2 = 0;
  var result = "";
  while (len--) {
    result += _rules2[tokens[i2].type](tokens, i2++, options, env, this);
  }
  return result;
};
Renderer.prototype.render = function(tokens, options, env) {
  var _rules2 = this.rules;
  var len = tokens.length, i2 = -1;
  var result = "";
  while (++i2 < len) {
    if (tokens[i2].type === "inline") {
      result += this.renderInline(tokens[i2].children, options, env);
    } else {
      result += _rules2[tokens[i2].type](tokens, i2, options, env, this);
    }
  }
  return result;
};
function Ruler() {
  this.__rules__ = [];
  this.__cache__ = null;
}
Ruler.prototype.__find__ = function(name) {
  var len = this.__rules__.length;
  var i2 = -1;
  while (len--) {
    if (this.__rules__[++i2].name === name) {
      return i2;
    }
  }
  return -1;
};
Ruler.prototype.__compile__ = function() {
  var self = this;
  var chains = [""];
  self.__rules__.forEach(function(rule) {
    if (!rule.enabled) {
      return;
    }
    rule.alt.forEach(function(altName) {
      if (chains.indexOf(altName) < 0) {
        chains.push(altName);
      }
    });
  });
  self.__cache__ = {};
  chains.forEach(function(chain) {
    self.__cache__[chain] = [];
    self.__rules__.forEach(function(rule) {
      if (!rule.enabled) {
        return;
      }
      if (chain && rule.alt.indexOf(chain) < 0) {
        return;
      }
      self.__cache__[chain].push(rule.fn);
    });
  });
};
Ruler.prototype.at = function(name, fn, options) {
  var idx = this.__find__(name);
  var opt = options || {};
  if (idx === -1) {
    throw new Error("Parser rule not found: " + name);
  }
  this.__rules__[idx].fn = fn;
  this.__rules__[idx].alt = opt.alt || [];
  this.__cache__ = null;
};
Ruler.prototype.before = function(beforeName, ruleName, fn, options) {
  var idx = this.__find__(beforeName);
  var opt = options || {};
  if (idx === -1) {
    throw new Error("Parser rule not found: " + beforeName);
  }
  this.__rules__.splice(idx, 0, {
    name: ruleName,
    enabled: true,
    fn,
    alt: opt.alt || []
  });
  this.__cache__ = null;
};
Ruler.prototype.after = function(afterName, ruleName, fn, options) {
  var idx = this.__find__(afterName);
  var opt = options || {};
  if (idx === -1) {
    throw new Error("Parser rule not found: " + afterName);
  }
  this.__rules__.splice(idx + 1, 0, {
    name: ruleName,
    enabled: true,
    fn,
    alt: opt.alt || []
  });
  this.__cache__ = null;
};
Ruler.prototype.push = function(ruleName, fn, options) {
  var opt = options || {};
  this.__rules__.push({
    name: ruleName,
    enabled: true,
    fn,
    alt: opt.alt || []
  });
  this.__cache__ = null;
};
Ruler.prototype.enable = function(list2, strict) {
  list2 = !Array.isArray(list2) ? [list2] : list2;
  if (strict) {
    this.__rules__.forEach(function(rule) {
      rule.enabled = false;
    });
  }
  list2.forEach(function(name) {
    var idx = this.__find__(name);
    if (idx < 0) {
      throw new Error("Rules manager: invalid rule name " + name);
    }
    this.__rules__[idx].enabled = true;
  }, this);
  this.__cache__ = null;
};
Ruler.prototype.disable = function(list2) {
  list2 = !Array.isArray(list2) ? [list2] : list2;
  list2.forEach(function(name) {
    var idx = this.__find__(name);
    if (idx < 0) {
      throw new Error("Rules manager: invalid rule name " + name);
    }
    this.__rules__[idx].enabled = false;
  }, this);
  this.__cache__ = null;
};
Ruler.prototype.getRules = function(chainName) {
  if (this.__cache__ === null) {
    this.__compile__();
  }
  return this.__cache__[chainName] || [];
};
function block(state) {
  if (state.inlineMode) {
    state.tokens.push({
      type: "inline",
      content: state.src.replace(/\n/g, " ").trim(),
      level: 0,
      lines: [0, 1],
      children: []
    });
  } else {
    state.block.parse(state.src, state.options, state.env, state.tokens);
  }
}
function StateInline(src, parserInline, options, env, outTokens) {
  this.src = src;
  this.env = env;
  this.options = options;
  this.parser = parserInline;
  this.tokens = outTokens;
  this.pos = 0;
  this.posMax = this.src.length;
  this.level = 0;
  this.pending = "";
  this.pendingLevel = 0;
  this.cache = [];
  this.isInLabel = false;
  this.linkLevel = 0;
  this.linkContent = "";
  this.labelUnmatchedScopes = 0;
}
StateInline.prototype.pushPending = function() {
  this.tokens.push({
    type: "text",
    content: this.pending,
    level: this.pendingLevel
  });
  this.pending = "";
};
StateInline.prototype.push = function(token) {
  if (this.pending) {
    this.pushPending();
  }
  this.tokens.push(token);
  this.pendingLevel = this.level;
};
StateInline.prototype.cacheSet = function(key, val) {
  for (var i2 = this.cache.length; i2 <= key; i2++) {
    this.cache.push(0);
  }
  this.cache[key] = val;
};
StateInline.prototype.cacheGet = function(key) {
  return key < this.cache.length ? this.cache[key] : 0;
};
function parseLinkLabel(state, start) {
  var level, found, marker, labelEnd = -1, max = state.posMax, oldPos = state.pos, oldFlag = state.isInLabel;
  if (state.isInLabel) {
    return -1;
  }
  if (state.labelUnmatchedScopes) {
    state.labelUnmatchedScopes--;
    return -1;
  }
  state.pos = start + 1;
  state.isInLabel = true;
  level = 1;
  while (state.pos < max) {
    marker = state.src.charCodeAt(state.pos);
    if (marker === 91) {
      level++;
    } else if (marker === 93) {
      level--;
      if (level === 0) {
        found = true;
        break;
      }
    }
    state.parser.skipToken(state);
  }
  if (found) {
    labelEnd = state.pos;
    state.labelUnmatchedScopes = 0;
  } else {
    state.labelUnmatchedScopes = level - 1;
  }
  state.pos = oldPos;
  state.isInLabel = oldFlag;
  return labelEnd;
}
function parseAbbr(str, parserInline, options, env) {
  var state, labelEnd, pos, max, label, title;
  if (str.charCodeAt(0) !== 42) {
    return -1;
  }
  if (str.charCodeAt(1) !== 91) {
    return -1;
  }
  if (str.indexOf("]:") === -1) {
    return -1;
  }
  state = new StateInline(str, parserInline, options, env, []);
  labelEnd = parseLinkLabel(state, 1);
  if (labelEnd < 0 || str.charCodeAt(labelEnd + 1) !== 58) {
    return -1;
  }
  max = state.posMax;
  for (pos = labelEnd + 2; pos < max; pos++) {
    if (state.src.charCodeAt(pos) === 10) {
      break;
    }
  }
  label = str.slice(2, labelEnd);
  title = str.slice(labelEnd + 2, pos).trim();
  if (title.length === 0) {
    return -1;
  }
  if (!env.abbreviations) {
    env.abbreviations = {};
  }
  if (typeof env.abbreviations[":" + label] === "undefined") {
    env.abbreviations[":" + label] = title;
  }
  return pos;
}
function abbr(state) {
  var tokens = state.tokens, i2, l, content, pos;
  if (state.inlineMode) {
    return;
  }
  for (i2 = 1, l = tokens.length - 1; i2 < l; i2++) {
    if (tokens[i2 - 1].type === "paragraph_open" && tokens[i2].type === "inline" && tokens[i2 + 1].type === "paragraph_close") {
      content = tokens[i2].content;
      while (content.length) {
        pos = parseAbbr(content, state.inline, state.options, state.env);
        if (pos < 0) {
          break;
        }
        content = content.slice(pos).trim();
      }
      tokens[i2].content = content;
      if (!content.length) {
        tokens[i2 - 1].tight = true;
        tokens[i2 + 1].tight = true;
      }
    }
  }
}
function normalizeLink(url) {
  var normalized = replaceEntities(url);
  try {
    normalized = decodeURI(normalized);
  } catch (err) {
  }
  return encodeURI(normalized);
}
function parseLinkDestination(state, pos) {
  var code2, level, link, start = pos, max = state.posMax;
  if (state.src.charCodeAt(pos) === 60) {
    pos++;
    while (pos < max) {
      code2 = state.src.charCodeAt(pos);
      if (code2 === 10) {
        return false;
      }
      if (code2 === 62) {
        link = normalizeLink(unescapeMd(state.src.slice(start + 1, pos)));
        if (!state.parser.validateLink(link)) {
          return false;
        }
        state.pos = pos + 1;
        state.linkContent = link;
        return true;
      }
      if (code2 === 92 && pos + 1 < max) {
        pos += 2;
        continue;
      }
      pos++;
    }
    return false;
  }
  level = 0;
  while (pos < max) {
    code2 = state.src.charCodeAt(pos);
    if (code2 === 32) {
      break;
    }
    if (code2 < 32 || code2 === 127) {
      break;
    }
    if (code2 === 92 && pos + 1 < max) {
      pos += 2;
      continue;
    }
    if (code2 === 40) {
      level++;
      if (level > 1) {
        break;
      }
    }
    if (code2 === 41) {
      level--;
      if (level < 0) {
        break;
      }
    }
    pos++;
  }
  if (start === pos) {
    return false;
  }
  link = unescapeMd(state.src.slice(start, pos));
  if (!state.parser.validateLink(link)) {
    return false;
  }
  state.linkContent = link;
  state.pos = pos;
  return true;
}
function parseLinkTitle(state, pos) {
  var code2, start = pos, max = state.posMax, marker = state.src.charCodeAt(pos);
  if (marker !== 34 && marker !== 39 && marker !== 40) {
    return false;
  }
  pos++;
  if (marker === 40) {
    marker = 41;
  }
  while (pos < max) {
    code2 = state.src.charCodeAt(pos);
    if (code2 === marker) {
      state.pos = pos + 1;
      state.linkContent = unescapeMd(state.src.slice(start + 1, pos));
      return true;
    }
    if (code2 === 92 && pos + 1 < max) {
      pos += 2;
      continue;
    }
    pos++;
  }
  return false;
}
function normalizeReference(str) {
  return str.trim().replace(/\s+/g, " ").toUpperCase();
}
function parseReference(str, parser, options, env) {
  var state, labelEnd, pos, max, code2, start, href, title, label;
  if (str.charCodeAt(0) !== 91) {
    return -1;
  }
  if (str.indexOf("]:") === -1) {
    return -1;
  }
  state = new StateInline(str, parser, options, env, []);
  labelEnd = parseLinkLabel(state, 0);
  if (labelEnd < 0 || str.charCodeAt(labelEnd + 1) !== 58) {
    return -1;
  }
  max = state.posMax;
  for (pos = labelEnd + 2; pos < max; pos++) {
    code2 = state.src.charCodeAt(pos);
    if (code2 !== 32 && code2 !== 10) {
      break;
    }
  }
  if (!parseLinkDestination(state, pos)) {
    return -1;
  }
  href = state.linkContent;
  pos = state.pos;
  start = pos;
  for (pos = pos + 1; pos < max; pos++) {
    code2 = state.src.charCodeAt(pos);
    if (code2 !== 32 && code2 !== 10) {
      break;
    }
  }
  if (pos < max && start !== pos && parseLinkTitle(state, pos)) {
    title = state.linkContent;
    pos = state.pos;
  } else {
    title = "";
    pos = start;
  }
  while (pos < max && state.src.charCodeAt(pos) === 32) {
    pos++;
  }
  if (pos < max && state.src.charCodeAt(pos) !== 10) {
    return -1;
  }
  label = normalizeReference(str.slice(1, labelEnd));
  if (typeof env.references[label] === "undefined") {
    env.references[label] = { title, href };
  }
  return pos;
}
function references(state) {
  var tokens = state.tokens, i2, l, content, pos;
  state.env.references = state.env.references || {};
  if (state.inlineMode) {
    return;
  }
  for (i2 = 1, l = tokens.length - 1; i2 < l; i2++) {
    if (tokens[i2].type === "inline" && tokens[i2 - 1].type === "paragraph_open" && tokens[i2 + 1].type === "paragraph_close") {
      content = tokens[i2].content;
      while (content.length) {
        pos = parseReference(content, state.inline, state.options, state.env);
        if (pos < 0) {
          break;
        }
        content = content.slice(pos).trim();
      }
      tokens[i2].content = content;
      if (!content.length) {
        tokens[i2 - 1].tight = true;
        tokens[i2 + 1].tight = true;
      }
    }
  }
}
function inline(state) {
  var tokens = state.tokens, tok, i2, l;
  for (i2 = 0, l = tokens.length; i2 < l; i2++) {
    tok = tokens[i2];
    if (tok.type === "inline") {
      state.inline.parse(tok.content, state.options, state.env, tok.children);
    }
  }
}
function footnote_block(state) {
  var i2, l, j, t, lastParagraph, list2, tokens, current, currentLabel, level = 0, insideRef = false, refTokens = {};
  if (!state.env.footnotes) {
    return;
  }
  state.tokens = state.tokens.filter(function(tok) {
    if (tok.type === "footnote_reference_open") {
      insideRef = true;
      current = [];
      currentLabel = tok.label;
      return false;
    }
    if (tok.type === "footnote_reference_close") {
      insideRef = false;
      refTokens[":" + currentLabel] = current;
      return false;
    }
    if (insideRef) {
      current.push(tok);
    }
    return !insideRef;
  });
  if (!state.env.footnotes.list) {
    return;
  }
  list2 = state.env.footnotes.list;
  state.tokens.push({
    type: "footnote_block_open",
    level: level++
  });
  for (i2 = 0, l = list2.length; i2 < l; i2++) {
    state.tokens.push({
      type: "footnote_open",
      id: i2,
      level: level++
    });
    if (list2[i2].tokens) {
      tokens = [];
      tokens.push({
        type: "paragraph_open",
        tight: false,
        level: level++
      });
      tokens.push({
        type: "inline",
        content: "",
        level,
        children: list2[i2].tokens
      });
      tokens.push({
        type: "paragraph_close",
        tight: false,
        level: --level
      });
    } else if (list2[i2].label) {
      tokens = refTokens[":" + list2[i2].label];
    }
    state.tokens = state.tokens.concat(tokens);
    if (state.tokens[state.tokens.length - 1].type === "paragraph_close") {
      lastParagraph = state.tokens.pop();
    } else {
      lastParagraph = null;
    }
    t = list2[i2].count > 0 ? list2[i2].count : 1;
    for (j = 0; j < t; j++) {
      state.tokens.push({
        type: "footnote_anchor",
        id: i2,
        subId: j,
        level
      });
    }
    if (lastParagraph) {
      state.tokens.push(lastParagraph);
    }
    state.tokens.push({
      type: "footnote_close",
      level: --level
    });
  }
  state.tokens.push({
    type: "footnote_block_close",
    level: --level
  });
}
var PUNCT_CHARS = ` 
()[]'".,!?-`;
function regEscape(s) {
  return s.replace(/([-()\[\]{}+?*.$\^|,:#<!\\])/g, "\\$1");
}
function abbr2(state) {
  var i2, j, l, tokens, token, text3, nodes, pos, level, reg, m, regText, blockTokens = state.tokens;
  if (!state.env.abbreviations) {
    return;
  }
  if (!state.env.abbrRegExp) {
    regText = "(^|[" + PUNCT_CHARS.split("").map(regEscape).join("") + "])(" + Object.keys(state.env.abbreviations).map(function(x) {
      return x.substr(1);
    }).sort(function(a2, b) {
      return b.length - a2.length;
    }).map(regEscape).join("|") + ")($|[" + PUNCT_CHARS.split("").map(regEscape).join("") + "])";
    state.env.abbrRegExp = new RegExp(regText, "g");
  }
  reg = state.env.abbrRegExp;
  for (j = 0, l = blockTokens.length; j < l; j++) {
    if (blockTokens[j].type !== "inline") {
      continue;
    }
    tokens = blockTokens[j].children;
    for (i2 = tokens.length - 1; i2 >= 0; i2--) {
      token = tokens[i2];
      if (token.type !== "text") {
        continue;
      }
      pos = 0;
      text3 = token.content;
      reg.lastIndex = 0;
      level = token.level;
      nodes = [];
      while (m = reg.exec(text3)) {
        if (reg.lastIndex > pos) {
          nodes.push({
            type: "text",
            content: text3.slice(pos, m.index + m[1].length),
            level
          });
        }
        nodes.push({
          type: "abbr_open",
          title: state.env.abbreviations[":" + m[2]],
          level: level++
        });
        nodes.push({
          type: "text",
          content: m[2],
          level
        });
        nodes.push({
          type: "abbr_close",
          level: --level
        });
        pos = reg.lastIndex - m[3].length;
      }
      if (!nodes.length) {
        continue;
      }
      if (pos < text3.length) {
        nodes.push({
          type: "text",
          content: text3.slice(pos),
          level
        });
      }
      blockTokens[j].children = tokens = [].concat(tokens.slice(0, i2), nodes, tokens.slice(i2 + 1));
    }
  }
}
var RARE_RE = /\+-|\.\.|\?\?\?\?|!!!!|,,|--/;
var SCOPED_ABBR_RE = /\((c|tm|r|p)\)/ig;
var SCOPED_ABBR = {
  "c": "\xA9",
  "r": "\xAE",
  "p": "\xA7",
  "tm": "\u2122"
};
function replaceScopedAbbr(str) {
  if (str.indexOf("(") < 0) {
    return str;
  }
  return str.replace(SCOPED_ABBR_RE, function(match, name) {
    return SCOPED_ABBR[name.toLowerCase()];
  });
}
function replace(state) {
  var i2, token, text3, inlineTokens, blkIdx;
  if (!state.options.typographer) {
    return;
  }
  for (blkIdx = state.tokens.length - 1; blkIdx >= 0; blkIdx--) {
    if (state.tokens[blkIdx].type !== "inline") {
      continue;
    }
    inlineTokens = state.tokens[blkIdx].children;
    for (i2 = inlineTokens.length - 1; i2 >= 0; i2--) {
      token = inlineTokens[i2];
      if (token.type === "text") {
        text3 = token.content;
        text3 = replaceScopedAbbr(text3);
        if (RARE_RE.test(text3)) {
          text3 = text3.replace(/\+-/g, "\xB1").replace(/\.{2,}/g, "\u2026").replace(/([?!])…/g, "$1..").replace(/([?!]){4,}/g, "$1$1$1").replace(/,{2,}/g, ",").replace(/(^|[^-])---([^-]|$)/mg, "$1\u2014$2").replace(/(^|\s)--(\s|$)/mg, "$1\u2013$2").replace(/(^|[^-\s])--([^-\s]|$)/mg, "$1\u2013$2");
        }
        token.content = text3;
      }
    }
  }
}
var QUOTE_TEST_RE = /['"]/;
var QUOTE_RE = /['"]/g;
var PUNCT_RE = /[-\s()\[\]]/;
var APOSTROPHE = "\u2019";
function isLetter(str, pos) {
  if (pos < 0 || pos >= str.length) {
    return false;
  }
  return !PUNCT_RE.test(str[pos]);
}
function replaceAt(str, index, ch) {
  return str.substr(0, index) + ch + str.substr(index + 1);
}
function smartquotes(state) {
  var i2, token, text3, t, pos, max, thisLevel, lastSpace, nextSpace, item, canOpen, canClose, j, isSingle, blkIdx, tokens, stack;
  if (!state.options.typographer) {
    return;
  }
  stack = [];
  for (blkIdx = state.tokens.length - 1; blkIdx >= 0; blkIdx--) {
    if (state.tokens[blkIdx].type !== "inline") {
      continue;
    }
    tokens = state.tokens[blkIdx].children;
    stack.length = 0;
    for (i2 = 0; i2 < tokens.length; i2++) {
      token = tokens[i2];
      if (token.type !== "text" || QUOTE_TEST_RE.test(token.text)) {
        continue;
      }
      thisLevel = tokens[i2].level;
      for (j = stack.length - 1; j >= 0; j--) {
        if (stack[j].level <= thisLevel) {
          break;
        }
      }
      stack.length = j + 1;
      text3 = token.content;
      pos = 0;
      max = text3.length;
      OUTER:
        while (pos < max) {
          QUOTE_RE.lastIndex = pos;
          t = QUOTE_RE.exec(text3);
          if (!t) {
            break;
          }
          lastSpace = !isLetter(text3, t.index - 1);
          pos = t.index + 1;
          isSingle = t[0] === "'";
          nextSpace = !isLetter(text3, pos);
          if (!nextSpace && !lastSpace) {
            if (isSingle) {
              token.content = replaceAt(token.content, t.index, APOSTROPHE);
            }
            continue;
          }
          canOpen = !nextSpace;
          canClose = !lastSpace;
          if (canClose) {
            for (j = stack.length - 1; j >= 0; j--) {
              item = stack[j];
              if (stack[j].level < thisLevel) {
                break;
              }
              if (item.single === isSingle && stack[j].level === thisLevel) {
                item = stack[j];
                if (isSingle) {
                  tokens[item.token].content = replaceAt(tokens[item.token].content, item.pos, state.options.quotes[2]);
                  token.content = replaceAt(token.content, t.index, state.options.quotes[3]);
                } else {
                  tokens[item.token].content = replaceAt(tokens[item.token].content, item.pos, state.options.quotes[0]);
                  token.content = replaceAt(token.content, t.index, state.options.quotes[1]);
                }
                stack.length = j;
                continue OUTER;
              }
            }
          }
          if (canOpen) {
            stack.push({
              token: i2,
              pos: t.index,
              single: isSingle,
              level: thisLevel
            });
          } else if (canClose && isSingle) {
            token.content = replaceAt(token.content, t.index, APOSTROPHE);
          }
        }
    }
  }
}
var _rules = [
  ["block", block],
  ["abbr", abbr],
  ["references", references],
  ["inline", inline],
  ["footnote_tail", footnote_block],
  ["abbr2", abbr2],
  ["replacements", replace],
  ["smartquotes", smartquotes]
];
function Core() {
  this.options = {};
  this.ruler = new Ruler();
  for (var i2 = 0; i2 < _rules.length; i2++) {
    this.ruler.push(_rules[i2][0], _rules[i2][1]);
  }
}
Core.prototype.process = function(state) {
  var i2, l, rules2;
  rules2 = this.ruler.getRules("");
  for (i2 = 0, l = rules2.length; i2 < l; i2++) {
    rules2[i2](state);
  }
};
function StateBlock(src, parser, options, env, tokens) {
  var ch, s, start, pos, len, indent, indent_found;
  this.src = src;
  this.parser = parser;
  this.options = options;
  this.env = env;
  this.tokens = tokens;
  this.bMarks = [];
  this.eMarks = [];
  this.tShift = [];
  this.blkIndent = 0;
  this.line = 0;
  this.lineMax = 0;
  this.tight = false;
  this.parentType = "root";
  this.ddIndent = -1;
  this.level = 0;
  this.result = "";
  s = this.src;
  indent = 0;
  indent_found = false;
  for (start = pos = indent = 0, len = s.length; pos < len; pos++) {
    ch = s.charCodeAt(pos);
    if (!indent_found) {
      if (ch === 32) {
        indent++;
        continue;
      } else {
        indent_found = true;
      }
    }
    if (ch === 10 || pos === len - 1) {
      if (ch !== 10) {
        pos++;
      }
      this.bMarks.push(start);
      this.eMarks.push(pos);
      this.tShift.push(indent);
      indent_found = false;
      indent = 0;
      start = pos + 1;
    }
  }
  this.bMarks.push(s.length);
  this.eMarks.push(s.length);
  this.tShift.push(0);
  this.lineMax = this.bMarks.length - 1;
}
StateBlock.prototype.isEmpty = function isEmpty(line) {
  return this.bMarks[line] + this.tShift[line] >= this.eMarks[line];
};
StateBlock.prototype.skipEmptyLines = function skipEmptyLines(from) {
  for (var max = this.lineMax; from < max; from++) {
    if (this.bMarks[from] + this.tShift[from] < this.eMarks[from]) {
      break;
    }
  }
  return from;
};
StateBlock.prototype.skipSpaces = function skipSpaces(pos) {
  for (var max = this.src.length; pos < max; pos++) {
    if (this.src.charCodeAt(pos) !== 32) {
      break;
    }
  }
  return pos;
};
StateBlock.prototype.skipChars = function skipChars(pos, code2) {
  for (var max = this.src.length; pos < max; pos++) {
    if (this.src.charCodeAt(pos) !== code2) {
      break;
    }
  }
  return pos;
};
StateBlock.prototype.skipCharsBack = function skipCharsBack(pos, code2, min) {
  if (pos <= min) {
    return pos;
  }
  while (pos > min) {
    if (code2 !== this.src.charCodeAt(--pos)) {
      return pos + 1;
    }
  }
  return pos;
};
StateBlock.prototype.getLines = function getLines(begin, end, indent, keepLastLF) {
  var i2, first, last, queue, shift, line = begin;
  if (begin >= end) {
    return "";
  }
  if (line + 1 === end) {
    first = this.bMarks[line] + Math.min(this.tShift[line], indent);
    last = keepLastLF ? this.eMarks[line] + 1 : this.eMarks[line];
    return this.src.slice(first, last);
  }
  queue = new Array(end - begin);
  for (i2 = 0; line < end; line++, i2++) {
    shift = this.tShift[line];
    if (shift > indent) {
      shift = indent;
    }
    if (shift < 0) {
      shift = 0;
    }
    first = this.bMarks[line] + shift;
    if (line + 1 < end || keepLastLF) {
      last = this.eMarks[line] + 1;
    } else {
      last = this.eMarks[line];
    }
    queue[i2] = this.src.slice(first, last);
  }
  return queue.join("");
};
function code(state, startLine, endLine) {
  var nextLine, last;
  if (state.tShift[startLine] - state.blkIndent < 4) {
    return false;
  }
  last = nextLine = startLine + 1;
  while (nextLine < endLine) {
    if (state.isEmpty(nextLine)) {
      nextLine++;
      continue;
    }
    if (state.tShift[nextLine] - state.blkIndent >= 4) {
      nextLine++;
      last = nextLine;
      continue;
    }
    break;
  }
  state.line = nextLine;
  state.tokens.push({
    type: "code",
    content: state.getLines(startLine, last, 4 + state.blkIndent, true),
    block: true,
    lines: [startLine, state.line],
    level: state.level
  });
  return true;
}
function fences(state, startLine, endLine, silent) {
  var marker, len, params, nextLine, mem, haveEndMarker = false, pos = state.bMarks[startLine] + state.tShift[startLine], max = state.eMarks[startLine];
  if (pos + 3 > max) {
    return false;
  }
  marker = state.src.charCodeAt(pos);
  if (marker !== 126 && marker !== 96) {
    return false;
  }
  mem = pos;
  pos = state.skipChars(pos, marker);
  len = pos - mem;
  if (len < 3) {
    return false;
  }
  params = state.src.slice(pos, max).trim();
  if (params.indexOf("`") >= 0) {
    return false;
  }
  if (silent) {
    return true;
  }
  nextLine = startLine;
  for (; ; ) {
    nextLine++;
    if (nextLine >= endLine) {
      break;
    }
    pos = mem = state.bMarks[nextLine] + state.tShift[nextLine];
    max = state.eMarks[nextLine];
    if (pos < max && state.tShift[nextLine] < state.blkIndent) {
      break;
    }
    if (state.src.charCodeAt(pos) !== marker) {
      continue;
    }
    if (state.tShift[nextLine] - state.blkIndent >= 4) {
      continue;
    }
    pos = state.skipChars(pos, marker);
    if (pos - mem < len) {
      continue;
    }
    pos = state.skipSpaces(pos);
    if (pos < max) {
      continue;
    }
    haveEndMarker = true;
    break;
  }
  len = state.tShift[startLine];
  state.line = nextLine + (haveEndMarker ? 1 : 0);
  state.tokens.push({
    type: "fence",
    params,
    content: state.getLines(startLine + 1, nextLine, len, true),
    lines: [startLine, state.line],
    level: state.level
  });
  return true;
}
function blockquote(state, startLine, endLine, silent) {
  var nextLine, lastLineEmpty, oldTShift, oldBMarks, oldIndent, oldParentType, lines, terminatorRules, i2, l, terminate, pos = state.bMarks[startLine] + state.tShift[startLine], max = state.eMarks[startLine];
  if (pos > max) {
    return false;
  }
  if (state.src.charCodeAt(pos++) !== 62) {
    return false;
  }
  if (state.level >= state.options.maxNesting) {
    return false;
  }
  if (silent) {
    return true;
  }
  if (state.src.charCodeAt(pos) === 32) {
    pos++;
  }
  oldIndent = state.blkIndent;
  state.blkIndent = 0;
  oldBMarks = [state.bMarks[startLine]];
  state.bMarks[startLine] = pos;
  pos = pos < max ? state.skipSpaces(pos) : pos;
  lastLineEmpty = pos >= max;
  oldTShift = [state.tShift[startLine]];
  state.tShift[startLine] = pos - state.bMarks[startLine];
  terminatorRules = state.parser.ruler.getRules("blockquote");
  for (nextLine = startLine + 1; nextLine < endLine; nextLine++) {
    pos = state.bMarks[nextLine] + state.tShift[nextLine];
    max = state.eMarks[nextLine];
    if (pos >= max) {
      break;
    }
    if (state.src.charCodeAt(pos++) === 62) {
      if (state.src.charCodeAt(pos) === 32) {
        pos++;
      }
      oldBMarks.push(state.bMarks[nextLine]);
      state.bMarks[nextLine] = pos;
      pos = pos < max ? state.skipSpaces(pos) : pos;
      lastLineEmpty = pos >= max;
      oldTShift.push(state.tShift[nextLine]);
      state.tShift[nextLine] = pos - state.bMarks[nextLine];
      continue;
    }
    if (lastLineEmpty) {
      break;
    }
    terminate = false;
    for (i2 = 0, l = terminatorRules.length; i2 < l; i2++) {
      if (terminatorRules[i2](state, nextLine, endLine, true)) {
        terminate = true;
        break;
      }
    }
    if (terminate) {
      break;
    }
    oldBMarks.push(state.bMarks[nextLine]);
    oldTShift.push(state.tShift[nextLine]);
    state.tShift[nextLine] = -1337;
  }
  oldParentType = state.parentType;
  state.parentType = "blockquote";
  state.tokens.push({
    type: "blockquote_open",
    lines: lines = [startLine, 0],
    level: state.level++
  });
  state.parser.tokenize(state, startLine, nextLine);
  state.tokens.push({
    type: "blockquote_close",
    level: --state.level
  });
  state.parentType = oldParentType;
  lines[1] = state.line;
  for (i2 = 0; i2 < oldTShift.length; i2++) {
    state.bMarks[i2 + startLine] = oldBMarks[i2];
    state.tShift[i2 + startLine] = oldTShift[i2];
  }
  state.blkIndent = oldIndent;
  return true;
}
function hr(state, startLine, endLine, silent) {
  var marker, cnt, ch, pos = state.bMarks[startLine], max = state.eMarks[startLine];
  pos += state.tShift[startLine];
  if (pos > max) {
    return false;
  }
  marker = state.src.charCodeAt(pos++);
  if (marker !== 42 && marker !== 45 && marker !== 95) {
    return false;
  }
  cnt = 1;
  while (pos < max) {
    ch = state.src.charCodeAt(pos++);
    if (ch !== marker && ch !== 32) {
      return false;
    }
    if (ch === marker) {
      cnt++;
    }
  }
  if (cnt < 3) {
    return false;
  }
  if (silent) {
    return true;
  }
  state.line = startLine + 1;
  state.tokens.push({
    type: "hr",
    lines: [startLine, state.line],
    level: state.level
  });
  return true;
}
function skipBulletListMarker(state, startLine) {
  var marker, pos, max;
  pos = state.bMarks[startLine] + state.tShift[startLine];
  max = state.eMarks[startLine];
  if (pos >= max) {
    return -1;
  }
  marker = state.src.charCodeAt(pos++);
  if (marker !== 42 && marker !== 45 && marker !== 43) {
    return -1;
  }
  if (pos < max && state.src.charCodeAt(pos) !== 32) {
    return -1;
  }
  return pos;
}
function skipOrderedListMarker(state, startLine) {
  var ch, pos = state.bMarks[startLine] + state.tShift[startLine], max = state.eMarks[startLine];
  if (pos + 1 >= max) {
    return -1;
  }
  ch = state.src.charCodeAt(pos++);
  if (ch < 48 || ch > 57) {
    return -1;
  }
  for (; ; ) {
    if (pos >= max) {
      return -1;
    }
    ch = state.src.charCodeAt(pos++);
    if (ch >= 48 && ch <= 57) {
      continue;
    }
    if (ch === 41 || ch === 46) {
      break;
    }
    return -1;
  }
  if (pos < max && state.src.charCodeAt(pos) !== 32) {
    return -1;
  }
  return pos;
}
function markTightParagraphs(state, idx) {
  var i2, l, level = state.level + 2;
  for (i2 = idx + 2, l = state.tokens.length - 2; i2 < l; i2++) {
    if (state.tokens[i2].level === level && state.tokens[i2].type === "paragraph_open") {
      state.tokens[i2 + 2].tight = true;
      state.tokens[i2].tight = true;
      i2 += 2;
    }
  }
}
function list(state, startLine, endLine, silent) {
  var nextLine, indent, oldTShift, oldIndent, oldTight, oldParentType, start, posAfterMarker, max, indentAfterMarker, markerValue, markerCharCode, isOrdered, contentStart, listTokIdx, prevEmptyEnd, listLines, itemLines, tight = true, terminatorRules, i2, l, terminate;
  if ((posAfterMarker = skipOrderedListMarker(state, startLine)) >= 0) {
    isOrdered = true;
  } else if ((posAfterMarker = skipBulletListMarker(state, startLine)) >= 0) {
    isOrdered = false;
  } else {
    return false;
  }
  if (state.level >= state.options.maxNesting) {
    return false;
  }
  markerCharCode = state.src.charCodeAt(posAfterMarker - 1);
  if (silent) {
    return true;
  }
  listTokIdx = state.tokens.length;
  if (isOrdered) {
    start = state.bMarks[startLine] + state.tShift[startLine];
    markerValue = Number(state.src.substr(start, posAfterMarker - start - 1));
    state.tokens.push({
      type: "ordered_list_open",
      order: markerValue,
      lines: listLines = [startLine, 0],
      level: state.level++
    });
  } else {
    state.tokens.push({
      type: "bullet_list_open",
      lines: listLines = [startLine, 0],
      level: state.level++
    });
  }
  nextLine = startLine;
  prevEmptyEnd = false;
  terminatorRules = state.parser.ruler.getRules("list");
  while (nextLine < endLine) {
    contentStart = state.skipSpaces(posAfterMarker);
    max = state.eMarks[nextLine];
    if (contentStart >= max) {
      indentAfterMarker = 1;
    } else {
      indentAfterMarker = contentStart - posAfterMarker;
    }
    if (indentAfterMarker > 4) {
      indentAfterMarker = 1;
    }
    if (indentAfterMarker < 1) {
      indentAfterMarker = 1;
    }
    indent = posAfterMarker - state.bMarks[nextLine] + indentAfterMarker;
    state.tokens.push({
      type: "list_item_open",
      lines: itemLines = [startLine, 0],
      level: state.level++
    });
    oldIndent = state.blkIndent;
    oldTight = state.tight;
    oldTShift = state.tShift[startLine];
    oldParentType = state.parentType;
    state.tShift[startLine] = contentStart - state.bMarks[startLine];
    state.blkIndent = indent;
    state.tight = true;
    state.parentType = "list";
    state.parser.tokenize(state, startLine, endLine, true);
    if (!state.tight || prevEmptyEnd) {
      tight = false;
    }
    prevEmptyEnd = state.line - startLine > 1 && state.isEmpty(state.line - 1);
    state.blkIndent = oldIndent;
    state.tShift[startLine] = oldTShift;
    state.tight = oldTight;
    state.parentType = oldParentType;
    state.tokens.push({
      type: "list_item_close",
      level: --state.level
    });
    nextLine = startLine = state.line;
    itemLines[1] = nextLine;
    contentStart = state.bMarks[startLine];
    if (nextLine >= endLine) {
      break;
    }
    if (state.isEmpty(nextLine)) {
      break;
    }
    if (state.tShift[nextLine] < state.blkIndent) {
      break;
    }
    terminate = false;
    for (i2 = 0, l = terminatorRules.length; i2 < l; i2++) {
      if (terminatorRules[i2](state, nextLine, endLine, true)) {
        terminate = true;
        break;
      }
    }
    if (terminate) {
      break;
    }
    if (isOrdered) {
      posAfterMarker = skipOrderedListMarker(state, nextLine);
      if (posAfterMarker < 0) {
        break;
      }
    } else {
      posAfterMarker = skipBulletListMarker(state, nextLine);
      if (posAfterMarker < 0) {
        break;
      }
    }
    if (markerCharCode !== state.src.charCodeAt(posAfterMarker - 1)) {
      break;
    }
  }
  state.tokens.push({
    type: isOrdered ? "ordered_list_close" : "bullet_list_close",
    level: --state.level
  });
  listLines[1] = nextLine;
  state.line = nextLine;
  if (tight) {
    markTightParagraphs(state, listTokIdx);
  }
  return true;
}
function footnote(state, startLine, endLine, silent) {
  var oldBMark, oldTShift, oldParentType, pos, label, start = state.bMarks[startLine] + state.tShift[startLine], max = state.eMarks[startLine];
  if (start + 4 > max) {
    return false;
  }
  if (state.src.charCodeAt(start) !== 91) {
    return false;
  }
  if (state.src.charCodeAt(start + 1) !== 94) {
    return false;
  }
  if (state.level >= state.options.maxNesting) {
    return false;
  }
  for (pos = start + 2; pos < max; pos++) {
    if (state.src.charCodeAt(pos) === 32) {
      return false;
    }
    if (state.src.charCodeAt(pos) === 93) {
      break;
    }
  }
  if (pos === start + 2) {
    return false;
  }
  if (pos + 1 >= max || state.src.charCodeAt(++pos) !== 58) {
    return false;
  }
  if (silent) {
    return true;
  }
  pos++;
  if (!state.env.footnotes) {
    state.env.footnotes = {};
  }
  if (!state.env.footnotes.refs) {
    state.env.footnotes.refs = {};
  }
  label = state.src.slice(start + 2, pos - 2);
  state.env.footnotes.refs[":" + label] = -1;
  state.tokens.push({
    type: "footnote_reference_open",
    label,
    level: state.level++
  });
  oldBMark = state.bMarks[startLine];
  oldTShift = state.tShift[startLine];
  oldParentType = state.parentType;
  state.tShift[startLine] = state.skipSpaces(pos) - pos;
  state.bMarks[startLine] = pos;
  state.blkIndent += 4;
  state.parentType = "footnote";
  if (state.tShift[startLine] < state.blkIndent) {
    state.tShift[startLine] += state.blkIndent;
    state.bMarks[startLine] -= state.blkIndent;
  }
  state.parser.tokenize(state, startLine, endLine, true);
  state.parentType = oldParentType;
  state.blkIndent -= 4;
  state.tShift[startLine] = oldTShift;
  state.bMarks[startLine] = oldBMark;
  state.tokens.push({
    type: "footnote_reference_close",
    level: --state.level
  });
  return true;
}
function heading(state, startLine, endLine, silent) {
  var ch, level, tmp, pos = state.bMarks[startLine] + state.tShift[startLine], max = state.eMarks[startLine];
  if (pos >= max) {
    return false;
  }
  ch = state.src.charCodeAt(pos);
  if (ch !== 35 || pos >= max) {
    return false;
  }
  level = 1;
  ch = state.src.charCodeAt(++pos);
  while (ch === 35 && pos < max && level <= 6) {
    level++;
    ch = state.src.charCodeAt(++pos);
  }
  if (level > 6 || pos < max && ch !== 32) {
    return false;
  }
  if (silent) {
    return true;
  }
  max = state.skipCharsBack(max, 32, pos);
  tmp = state.skipCharsBack(max, 35, pos);
  if (tmp > pos && state.src.charCodeAt(tmp - 1) === 32) {
    max = tmp;
  }
  state.line = startLine + 1;
  state.tokens.push({
    type: "heading_open",
    hLevel: level,
    lines: [startLine, state.line],
    level: state.level
  });
  if (pos < max) {
    state.tokens.push({
      type: "inline",
      content: state.src.slice(pos, max).trim(),
      level: state.level + 1,
      lines: [startLine, state.line],
      children: []
    });
  }
  state.tokens.push({ type: "heading_close", hLevel: level, level: state.level });
  return true;
}
function lheading(state, startLine, endLine) {
  var marker, pos, max, next = startLine + 1;
  if (next >= endLine) {
    return false;
  }
  if (state.tShift[next] < state.blkIndent) {
    return false;
  }
  if (state.tShift[next] - state.blkIndent > 3) {
    return false;
  }
  pos = state.bMarks[next] + state.tShift[next];
  max = state.eMarks[next];
  if (pos >= max) {
    return false;
  }
  marker = state.src.charCodeAt(pos);
  if (marker !== 45 && marker !== 61) {
    return false;
  }
  pos = state.skipChars(pos, marker);
  pos = state.skipSpaces(pos);
  if (pos < max) {
    return false;
  }
  pos = state.bMarks[startLine] + state.tShift[startLine];
  state.line = next + 1;
  state.tokens.push({
    type: "heading_open",
    hLevel: marker === 61 ? 1 : 2,
    lines: [startLine, state.line],
    level: state.level
  });
  state.tokens.push({
    type: "inline",
    content: state.src.slice(pos, state.eMarks[startLine]).trim(),
    level: state.level + 1,
    lines: [startLine, state.line - 1],
    children: []
  });
  state.tokens.push({
    type: "heading_close",
    hLevel: marker === 61 ? 1 : 2,
    level: state.level
  });
  return true;
}
var html_blocks = {};
[
  "article",
  "aside",
  "button",
  "blockquote",
  "body",
  "canvas",
  "caption",
  "col",
  "colgroup",
  "dd",
  "div",
  "dl",
  "dt",
  "embed",
  "fieldset",
  "figcaption",
  "figure",
  "footer",
  "form",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hgroup",
  "hr",
  "iframe",
  "li",
  "map",
  "object",
  "ol",
  "output",
  "p",
  "pre",
  "progress",
  "script",
  "section",
  "style",
  "table",
  "tbody",
  "td",
  "textarea",
  "tfoot",
  "th",
  "tr",
  "thead",
  "ul",
  "video"
].forEach(function(name) {
  html_blocks[name] = true;
});
var HTML_TAG_OPEN_RE = /^<([a-zA-Z]{1,15})[\s\/>]/;
var HTML_TAG_CLOSE_RE = /^<\/([a-zA-Z]{1,15})[\s>]/;
function isLetter$1(ch) {
  var lc = ch | 32;
  return lc >= 97 && lc <= 122;
}
function htmlblock(state, startLine, endLine, silent) {
  var ch, match, nextLine, pos = state.bMarks[startLine], max = state.eMarks[startLine], shift = state.tShift[startLine];
  pos += shift;
  if (!state.options.html) {
    return false;
  }
  if (shift > 3 || pos + 2 >= max) {
    return false;
  }
  if (state.src.charCodeAt(pos) !== 60) {
    return false;
  }
  ch = state.src.charCodeAt(pos + 1);
  if (ch === 33 || ch === 63) {
    if (silent) {
      return true;
    }
  } else if (ch === 47 || isLetter$1(ch)) {
    if (ch === 47) {
      match = state.src.slice(pos, max).match(HTML_TAG_CLOSE_RE);
      if (!match) {
        return false;
      }
    } else {
      match = state.src.slice(pos, max).match(HTML_TAG_OPEN_RE);
      if (!match) {
        return false;
      }
    }
    if (html_blocks[match[1].toLowerCase()] !== true) {
      return false;
    }
    if (silent) {
      return true;
    }
  } else {
    return false;
  }
  nextLine = startLine + 1;
  while (nextLine < state.lineMax && !state.isEmpty(nextLine)) {
    nextLine++;
  }
  state.line = nextLine;
  state.tokens.push({
    type: "htmlblock",
    level: state.level,
    lines: [startLine, state.line],
    content: state.getLines(startLine, nextLine, 0, true)
  });
  return true;
}
function getLine(state, line) {
  var pos = state.bMarks[line] + state.blkIndent, max = state.eMarks[line];
  return state.src.substr(pos, max - pos);
}
function table(state, startLine, endLine, silent) {
  var ch, lineText, pos, i2, nextLine, rows, cell, aligns, t, tableLines, tbodyLines;
  if (startLine + 2 > endLine) {
    return false;
  }
  nextLine = startLine + 1;
  if (state.tShift[nextLine] < state.blkIndent) {
    return false;
  }
  pos = state.bMarks[nextLine] + state.tShift[nextLine];
  if (pos >= state.eMarks[nextLine]) {
    return false;
  }
  ch = state.src.charCodeAt(pos);
  if (ch !== 124 && ch !== 45 && ch !== 58) {
    return false;
  }
  lineText = getLine(state, startLine + 1);
  if (!/^[-:| ]+$/.test(lineText)) {
    return false;
  }
  rows = lineText.split("|");
  if (rows <= 2) {
    return false;
  }
  aligns = [];
  for (i2 = 0; i2 < rows.length; i2++) {
    t = rows[i2].trim();
    if (!t) {
      if (i2 === 0 || i2 === rows.length - 1) {
        continue;
      } else {
        return false;
      }
    }
    if (!/^:?-+:?$/.test(t)) {
      return false;
    }
    if (t.charCodeAt(t.length - 1) === 58) {
      aligns.push(t.charCodeAt(0) === 58 ? "center" : "right");
    } else if (t.charCodeAt(0) === 58) {
      aligns.push("left");
    } else {
      aligns.push("");
    }
  }
  lineText = getLine(state, startLine).trim();
  if (lineText.indexOf("|") === -1) {
    return false;
  }
  rows = lineText.replace(/^\||\|$/g, "").split("|");
  if (aligns.length !== rows.length) {
    return false;
  }
  if (silent) {
    return true;
  }
  state.tokens.push({
    type: "table_open",
    lines: tableLines = [startLine, 0],
    level: state.level++
  });
  state.tokens.push({
    type: "thead_open",
    lines: [startLine, startLine + 1],
    level: state.level++
  });
  state.tokens.push({
    type: "tr_open",
    lines: [startLine, startLine + 1],
    level: state.level++
  });
  for (i2 = 0; i2 < rows.length; i2++) {
    state.tokens.push({
      type: "th_open",
      align: aligns[i2],
      lines: [startLine, startLine + 1],
      level: state.level++
    });
    state.tokens.push({
      type: "inline",
      content: rows[i2].trim(),
      lines: [startLine, startLine + 1],
      level: state.level,
      children: []
    });
    state.tokens.push({ type: "th_close", level: --state.level });
  }
  state.tokens.push({ type: "tr_close", level: --state.level });
  state.tokens.push({ type: "thead_close", level: --state.level });
  state.tokens.push({
    type: "tbody_open",
    lines: tbodyLines = [startLine + 2, 0],
    level: state.level++
  });
  for (nextLine = startLine + 2; nextLine < endLine; nextLine++) {
    if (state.tShift[nextLine] < state.blkIndent) {
      break;
    }
    lineText = getLine(state, nextLine).trim();
    if (lineText.indexOf("|") === -1) {
      break;
    }
    rows = lineText.replace(/^\||\|$/g, "").split("|");
    state.tokens.push({ type: "tr_open", level: state.level++ });
    for (i2 = 0; i2 < rows.length; i2++) {
      state.tokens.push({ type: "td_open", align: aligns[i2], level: state.level++ });
      cell = rows[i2].substring(
        rows[i2].charCodeAt(0) === 124 ? 1 : 0,
        rows[i2].charCodeAt(rows[i2].length - 1) === 124 ? rows[i2].length - 1 : rows[i2].length
      ).trim();
      state.tokens.push({
        type: "inline",
        content: cell,
        level: state.level,
        children: []
      });
      state.tokens.push({ type: "td_close", level: --state.level });
    }
    state.tokens.push({ type: "tr_close", level: --state.level });
  }
  state.tokens.push({ type: "tbody_close", level: --state.level });
  state.tokens.push({ type: "table_close", level: --state.level });
  tableLines[1] = tbodyLines[1] = nextLine;
  state.line = nextLine;
  return true;
}
function skipMarker(state, line) {
  var pos, marker, start = state.bMarks[line] + state.tShift[line], max = state.eMarks[line];
  if (start >= max) {
    return -1;
  }
  marker = state.src.charCodeAt(start++);
  if (marker !== 126 && marker !== 58) {
    return -1;
  }
  pos = state.skipSpaces(start);
  if (start === pos) {
    return -1;
  }
  if (pos >= max) {
    return -1;
  }
  return pos;
}
function markTightParagraphs$1(state, idx) {
  var i2, l, level = state.level + 2;
  for (i2 = idx + 2, l = state.tokens.length - 2; i2 < l; i2++) {
    if (state.tokens[i2].level === level && state.tokens[i2].type === "paragraph_open") {
      state.tokens[i2 + 2].tight = true;
      state.tokens[i2].tight = true;
      i2 += 2;
    }
  }
}
function deflist(state, startLine, endLine, silent) {
  var contentStart, ddLine, dtLine, itemLines, listLines, listTokIdx, nextLine, oldIndent, oldDDIndent, oldParentType, oldTShift, oldTight, prevEmptyEnd, tight;
  if (silent) {
    if (state.ddIndent < 0) {
      return false;
    }
    return skipMarker(state, startLine) >= 0;
  }
  nextLine = startLine + 1;
  if (state.isEmpty(nextLine)) {
    if (++nextLine > endLine) {
      return false;
    }
  }
  if (state.tShift[nextLine] < state.blkIndent) {
    return false;
  }
  contentStart = skipMarker(state, nextLine);
  if (contentStart < 0) {
    return false;
  }
  if (state.level >= state.options.maxNesting) {
    return false;
  }
  listTokIdx = state.tokens.length;
  state.tokens.push({
    type: "dl_open",
    lines: listLines = [startLine, 0],
    level: state.level++
  });
  dtLine = startLine;
  ddLine = nextLine;
  OUTER:
    for (; ; ) {
      tight = true;
      prevEmptyEnd = false;
      state.tokens.push({
        type: "dt_open",
        lines: [dtLine, dtLine],
        level: state.level++
      });
      state.tokens.push({
        type: "inline",
        content: state.getLines(dtLine, dtLine + 1, state.blkIndent, false).trim(),
        level: state.level + 1,
        lines: [dtLine, dtLine],
        children: []
      });
      state.tokens.push({
        type: "dt_close",
        level: --state.level
      });
      for (; ; ) {
        state.tokens.push({
          type: "dd_open",
          lines: itemLines = [nextLine, 0],
          level: state.level++
        });
        oldTight = state.tight;
        oldDDIndent = state.ddIndent;
        oldIndent = state.blkIndent;
        oldTShift = state.tShift[ddLine];
        oldParentType = state.parentType;
        state.blkIndent = state.ddIndent = state.tShift[ddLine] + 2;
        state.tShift[ddLine] = contentStart - state.bMarks[ddLine];
        state.tight = true;
        state.parentType = "deflist";
        state.parser.tokenize(state, ddLine, endLine, true);
        if (!state.tight || prevEmptyEnd) {
          tight = false;
        }
        prevEmptyEnd = state.line - ddLine > 1 && state.isEmpty(state.line - 1);
        state.tShift[ddLine] = oldTShift;
        state.tight = oldTight;
        state.parentType = oldParentType;
        state.blkIndent = oldIndent;
        state.ddIndent = oldDDIndent;
        state.tokens.push({
          type: "dd_close",
          level: --state.level
        });
        itemLines[1] = nextLine = state.line;
        if (nextLine >= endLine) {
          break OUTER;
        }
        if (state.tShift[nextLine] < state.blkIndent) {
          break OUTER;
        }
        contentStart = skipMarker(state, nextLine);
        if (contentStart < 0) {
          break;
        }
        ddLine = nextLine;
      }
      if (nextLine >= endLine) {
        break;
      }
      dtLine = nextLine;
      if (state.isEmpty(dtLine)) {
        break;
      }
      if (state.tShift[dtLine] < state.blkIndent) {
        break;
      }
      ddLine = dtLine + 1;
      if (ddLine >= endLine) {
        break;
      }
      if (state.isEmpty(ddLine)) {
        ddLine++;
      }
      if (ddLine >= endLine) {
        break;
      }
      if (state.tShift[ddLine] < state.blkIndent) {
        break;
      }
      contentStart = skipMarker(state, ddLine);
      if (contentStart < 0) {
        break;
      }
    }
  state.tokens.push({
    type: "dl_close",
    level: --state.level
  });
  listLines[1] = nextLine;
  state.line = nextLine;
  if (tight) {
    markTightParagraphs$1(state, listTokIdx);
  }
  return true;
}
function paragraph(state, startLine) {
  var endLine, content, terminate, i2, l, nextLine = startLine + 1, terminatorRules;
  endLine = state.lineMax;
  if (nextLine < endLine && !state.isEmpty(nextLine)) {
    terminatorRules = state.parser.ruler.getRules("paragraph");
    for (; nextLine < endLine && !state.isEmpty(nextLine); nextLine++) {
      if (state.tShift[nextLine] - state.blkIndent > 3) {
        continue;
      }
      terminate = false;
      for (i2 = 0, l = terminatorRules.length; i2 < l; i2++) {
        if (terminatorRules[i2](state, nextLine, endLine, true)) {
          terminate = true;
          break;
        }
      }
      if (terminate) {
        break;
      }
    }
  }
  content = state.getLines(startLine, nextLine, state.blkIndent, false).trim();
  state.line = nextLine;
  if (content.length) {
    state.tokens.push({
      type: "paragraph_open",
      tight: false,
      lines: [startLine, state.line],
      level: state.level
    });
    state.tokens.push({
      type: "inline",
      content,
      level: state.level + 1,
      lines: [startLine, state.line],
      children: []
    });
    state.tokens.push({
      type: "paragraph_close",
      tight: false,
      level: state.level
    });
  }
  return true;
}
var _rules$1 = [
  ["code", code],
  ["fences", fences, ["paragraph", "blockquote", "list"]],
  ["blockquote", blockquote, ["paragraph", "blockquote", "list"]],
  ["hr", hr, ["paragraph", "blockquote", "list"]],
  ["list", list, ["paragraph", "blockquote"]],
  ["footnote", footnote, ["paragraph"]],
  ["heading", heading, ["paragraph", "blockquote"]],
  ["lheading", lheading],
  ["htmlblock", htmlblock, ["paragraph", "blockquote"]],
  ["table", table, ["paragraph"]],
  ["deflist", deflist, ["paragraph"]],
  ["paragraph", paragraph]
];
function ParserBlock() {
  this.ruler = new Ruler();
  for (var i2 = 0; i2 < _rules$1.length; i2++) {
    this.ruler.push(_rules$1[i2][0], _rules$1[i2][1], {
      alt: (_rules$1[i2][2] || []).slice()
    });
  }
}
ParserBlock.prototype.tokenize = function(state, startLine, endLine) {
  var rules2 = this.ruler.getRules("");
  var len = rules2.length;
  var line = startLine;
  var hasEmptyLines = false;
  var ok, i2;
  while (line < endLine) {
    state.line = line = state.skipEmptyLines(line);
    if (line >= endLine) {
      break;
    }
    if (state.tShift[line] < state.blkIndent) {
      break;
    }
    for (i2 = 0; i2 < len; i2++) {
      ok = rules2[i2](state, line, endLine, false);
      if (ok) {
        break;
      }
    }
    state.tight = !hasEmptyLines;
    if (state.isEmpty(state.line - 1)) {
      hasEmptyLines = true;
    }
    line = state.line;
    if (line < endLine && state.isEmpty(line)) {
      hasEmptyLines = true;
      line++;
      if (line < endLine && state.parentType === "list" && state.isEmpty(line)) {
        break;
      }
      state.line = line;
    }
  }
};
var TABS_SCAN_RE = /[\n\t]/g;
var NEWLINES_RE = /\r[\n\u0085]|[\u2424\u2028\u0085]/g;
var SPACES_RE = /\u00a0/g;
ParserBlock.prototype.parse = function(str, options, env, outTokens) {
  var state, lineStart = 0, lastTabPos = 0;
  if (!str) {
    return [];
  }
  str = str.replace(SPACES_RE, " ");
  str = str.replace(NEWLINES_RE, "\n");
  if (str.indexOf("	") >= 0) {
    str = str.replace(TABS_SCAN_RE, function(match, offset) {
      var result;
      if (str.charCodeAt(offset) === 10) {
        lineStart = offset + 1;
        lastTabPos = 0;
        return match;
      }
      result = "    ".slice((offset - lineStart - lastTabPos) % 4);
      lastTabPos = offset - lineStart + 1;
      return result;
    });
  }
  state = new StateBlock(str, this, options, env, outTokens);
  this.tokenize(state, state.line, state.lineMax);
};
function isTerminatorChar(ch) {
  switch (ch) {
    case 10:
    case 92:
    case 96:
    case 42:
    case 95:
    case 94:
    case 91:
    case 93:
    case 33:
    case 38:
    case 60:
    case 62:
    case 123:
    case 125:
    case 36:
    case 37:
    case 64:
    case 126:
    case 43:
    case 61:
    case 58:
      return true;
    default:
      return false;
  }
}
function text2(state, silent) {
  var pos = state.pos;
  while (pos < state.posMax && !isTerminatorChar(state.src.charCodeAt(pos))) {
    pos++;
  }
  if (pos === state.pos) {
    return false;
  }
  if (!silent) {
    state.pending += state.src.slice(state.pos, pos);
  }
  state.pos = pos;
  return true;
}
function newline(state, silent) {
  var pmax, max, pos = state.pos;
  if (state.src.charCodeAt(pos) !== 10) {
    return false;
  }
  pmax = state.pending.length - 1;
  max = state.posMax;
  if (!silent) {
    if (pmax >= 0 && state.pending.charCodeAt(pmax) === 32) {
      if (pmax >= 1 && state.pending.charCodeAt(pmax - 1) === 32) {
        for (var i2 = pmax - 2; i2 >= 0; i2--) {
          if (state.pending.charCodeAt(i2) !== 32) {
            state.pending = state.pending.substring(0, i2 + 1);
            break;
          }
        }
        state.push({
          type: "hardbreak",
          level: state.level
        });
      } else {
        state.pending = state.pending.slice(0, -1);
        state.push({
          type: "softbreak",
          level: state.level
        });
      }
    } else {
      state.push({
        type: "softbreak",
        level: state.level
      });
    }
  }
  pos++;
  while (pos < max && state.src.charCodeAt(pos) === 32) {
    pos++;
  }
  state.pos = pos;
  return true;
}
var ESCAPED = [];
for (i = 0; i < 256; i++) {
  ESCAPED.push(0);
}
var i;
"\\!\"#$%&'()*+,./:;<=>?@[]^_`{|}~-".split("").forEach(function(ch) {
  ESCAPED[ch.charCodeAt(0)] = 1;
});
function escape(state, silent) {
  var ch, pos = state.pos, max = state.posMax;
  if (state.src.charCodeAt(pos) !== 92) {
    return false;
  }
  pos++;
  if (pos < max) {
    ch = state.src.charCodeAt(pos);
    if (ch < 256 && ESCAPED[ch] !== 0) {
      if (!silent) {
        state.pending += state.src[pos];
      }
      state.pos += 2;
      return true;
    }
    if (ch === 10) {
      if (!silent) {
        state.push({
          type: "hardbreak",
          level: state.level
        });
      }
      pos++;
      while (pos < max && state.src.charCodeAt(pos) === 32) {
        pos++;
      }
      state.pos = pos;
      return true;
    }
  }
  if (!silent) {
    state.pending += "\\";
  }
  state.pos++;
  return true;
}
function backticks(state, silent) {
  var start, max, marker, matchStart, matchEnd, pos = state.pos, ch = state.src.charCodeAt(pos);
  if (ch !== 96) {
    return false;
  }
  start = pos;
  pos++;
  max = state.posMax;
  while (pos < max && state.src.charCodeAt(pos) === 96) {
    pos++;
  }
  marker = state.src.slice(start, pos);
  matchStart = matchEnd = pos;
  while ((matchStart = state.src.indexOf("`", matchEnd)) !== -1) {
    matchEnd = matchStart + 1;
    while (matchEnd < max && state.src.charCodeAt(matchEnd) === 96) {
      matchEnd++;
    }
    if (matchEnd - matchStart === marker.length) {
      if (!silent) {
        state.push({
          type: "code",
          content: state.src.slice(pos, matchStart).replace(/[ \n]+/g, " ").trim(),
          block: false,
          level: state.level
        });
      }
      state.pos = matchEnd;
      return true;
    }
  }
  if (!silent) {
    state.pending += marker;
  }
  state.pos += marker.length;
  return true;
}
function del(state, silent) {
  var found, pos, stack, max = state.posMax, start = state.pos, lastChar, nextChar;
  if (state.src.charCodeAt(start) !== 126) {
    return false;
  }
  if (silent) {
    return false;
  }
  if (start + 4 >= max) {
    return false;
  }
  if (state.src.charCodeAt(start + 1) !== 126) {
    return false;
  }
  if (state.level >= state.options.maxNesting) {
    return false;
  }
  lastChar = start > 0 ? state.src.charCodeAt(start - 1) : -1;
  nextChar = state.src.charCodeAt(start + 2);
  if (lastChar === 126) {
    return false;
  }
  if (nextChar === 126) {
    return false;
  }
  if (nextChar === 32 || nextChar === 10) {
    return false;
  }
  pos = start + 2;
  while (pos < max && state.src.charCodeAt(pos) === 126) {
    pos++;
  }
  if (pos > start + 3) {
    state.pos += pos - start;
    if (!silent) {
      state.pending += state.src.slice(start, pos);
    }
    return true;
  }
  state.pos = start + 2;
  stack = 1;
  while (state.pos + 1 < max) {
    if (state.src.charCodeAt(state.pos) === 126) {
      if (state.src.charCodeAt(state.pos + 1) === 126) {
        lastChar = state.src.charCodeAt(state.pos - 1);
        nextChar = state.pos + 2 < max ? state.src.charCodeAt(state.pos + 2) : -1;
        if (nextChar !== 126 && lastChar !== 126) {
          if (lastChar !== 32 && lastChar !== 10) {
            stack--;
          } else if (nextChar !== 32 && nextChar !== 10) {
            stack++;
          }
          if (stack <= 0) {
            found = true;
            break;
          }
        }
      }
    }
    state.parser.skipToken(state);
  }
  if (!found) {
    state.pos = start;
    return false;
  }
  state.posMax = state.pos;
  state.pos = start + 2;
  if (!silent) {
    state.push({ type: "del_open", level: state.level++ });
    state.parser.tokenize(state);
    state.push({ type: "del_close", level: --state.level });
  }
  state.pos = state.posMax + 2;
  state.posMax = max;
  return true;
}
function ins(state, silent) {
  var found, pos, stack, max = state.posMax, start = state.pos, lastChar, nextChar;
  if (state.src.charCodeAt(start) !== 43) {
    return false;
  }
  if (silent) {
    return false;
  }
  if (start + 4 >= max) {
    return false;
  }
  if (state.src.charCodeAt(start + 1) !== 43) {
    return false;
  }
  if (state.level >= state.options.maxNesting) {
    return false;
  }
  lastChar = start > 0 ? state.src.charCodeAt(start - 1) : -1;
  nextChar = state.src.charCodeAt(start + 2);
  if (lastChar === 43) {
    return false;
  }
  if (nextChar === 43) {
    return false;
  }
  if (nextChar === 32 || nextChar === 10) {
    return false;
  }
  pos = start + 2;
  while (pos < max && state.src.charCodeAt(pos) === 43) {
    pos++;
  }
  if (pos !== start + 2) {
    state.pos += pos - start;
    if (!silent) {
      state.pending += state.src.slice(start, pos);
    }
    return true;
  }
  state.pos = start + 2;
  stack = 1;
  while (state.pos + 1 < max) {
    if (state.src.charCodeAt(state.pos) === 43) {
      if (state.src.charCodeAt(state.pos + 1) === 43) {
        lastChar = state.src.charCodeAt(state.pos - 1);
        nextChar = state.pos + 2 < max ? state.src.charCodeAt(state.pos + 2) : -1;
        if (nextChar !== 43 && lastChar !== 43) {
          if (lastChar !== 32 && lastChar !== 10) {
            stack--;
          } else if (nextChar !== 32 && nextChar !== 10) {
            stack++;
          }
          if (stack <= 0) {
            found = true;
            break;
          }
        }
      }
    }
    state.parser.skipToken(state);
  }
  if (!found) {
    state.pos = start;
    return false;
  }
  state.posMax = state.pos;
  state.pos = start + 2;
  if (!silent) {
    state.push({ type: "ins_open", level: state.level++ });
    state.parser.tokenize(state);
    state.push({ type: "ins_close", level: --state.level });
  }
  state.pos = state.posMax + 2;
  state.posMax = max;
  return true;
}
function mark(state, silent) {
  var found, pos, stack, max = state.posMax, start = state.pos, lastChar, nextChar;
  if (state.src.charCodeAt(start) !== 61) {
    return false;
  }
  if (silent) {
    return false;
  }
  if (start + 4 >= max) {
    return false;
  }
  if (state.src.charCodeAt(start + 1) !== 61) {
    return false;
  }
  if (state.level >= state.options.maxNesting) {
    return false;
  }
  lastChar = start > 0 ? state.src.charCodeAt(start - 1) : -1;
  nextChar = state.src.charCodeAt(start + 2);
  if (lastChar === 61) {
    return false;
  }
  if (nextChar === 61) {
    return false;
  }
  if (nextChar === 32 || nextChar === 10) {
    return false;
  }
  pos = start + 2;
  while (pos < max && state.src.charCodeAt(pos) === 61) {
    pos++;
  }
  if (pos !== start + 2) {
    state.pos += pos - start;
    if (!silent) {
      state.pending += state.src.slice(start, pos);
    }
    return true;
  }
  state.pos = start + 2;
  stack = 1;
  while (state.pos + 1 < max) {
    if (state.src.charCodeAt(state.pos) === 61) {
      if (state.src.charCodeAt(state.pos + 1) === 61) {
        lastChar = state.src.charCodeAt(state.pos - 1);
        nextChar = state.pos + 2 < max ? state.src.charCodeAt(state.pos + 2) : -1;
        if (nextChar !== 61 && lastChar !== 61) {
          if (lastChar !== 32 && lastChar !== 10) {
            stack--;
          } else if (nextChar !== 32 && nextChar !== 10) {
            stack++;
          }
          if (stack <= 0) {
            found = true;
            break;
          }
        }
      }
    }
    state.parser.skipToken(state);
  }
  if (!found) {
    state.pos = start;
    return false;
  }
  state.posMax = state.pos;
  state.pos = start + 2;
  if (!silent) {
    state.push({ type: "mark_open", level: state.level++ });
    state.parser.tokenize(state);
    state.push({ type: "mark_close", level: --state.level });
  }
  state.pos = state.posMax + 2;
  state.posMax = max;
  return true;
}
function isAlphaNum(code2) {
  return code2 >= 48 && code2 <= 57 || code2 >= 65 && code2 <= 90 || code2 >= 97 && code2 <= 122;
}
function scanDelims(state, start) {
  var pos = start, lastChar, nextChar, count, can_open = true, can_close = true, max = state.posMax, marker = state.src.charCodeAt(start);
  lastChar = start > 0 ? state.src.charCodeAt(start - 1) : -1;
  while (pos < max && state.src.charCodeAt(pos) === marker) {
    pos++;
  }
  if (pos >= max) {
    can_open = false;
  }
  count = pos - start;
  if (count >= 4) {
    can_open = can_close = false;
  } else {
    nextChar = pos < max ? state.src.charCodeAt(pos) : -1;
    if (nextChar === 32 || nextChar === 10) {
      can_open = false;
    }
    if (lastChar === 32 || lastChar === 10) {
      can_close = false;
    }
    if (marker === 95) {
      if (isAlphaNum(lastChar)) {
        can_open = false;
      }
      if (isAlphaNum(nextChar)) {
        can_close = false;
      }
    }
  }
  return {
    can_open,
    can_close,
    delims: count
  };
}
function emphasis(state, silent) {
  var startCount, count, found, oldCount, newCount, stack, res, max = state.posMax, start = state.pos, marker = state.src.charCodeAt(start);
  if (marker !== 95 && marker !== 42) {
    return false;
  }
  if (silent) {
    return false;
  }
  res = scanDelims(state, start);
  startCount = res.delims;
  if (!res.can_open) {
    state.pos += startCount;
    if (!silent) {
      state.pending += state.src.slice(start, state.pos);
    }
    return true;
  }
  if (state.level >= state.options.maxNesting) {
    return false;
  }
  state.pos = start + startCount;
  stack = [startCount];
  while (state.pos < max) {
    if (state.src.charCodeAt(state.pos) === marker) {
      res = scanDelims(state, state.pos);
      count = res.delims;
      if (res.can_close) {
        oldCount = stack.pop();
        newCount = count;
        while (oldCount !== newCount) {
          if (newCount < oldCount) {
            stack.push(oldCount - newCount);
            break;
          }
          newCount -= oldCount;
          if (stack.length === 0) {
            break;
          }
          state.pos += oldCount;
          oldCount = stack.pop();
        }
        if (stack.length === 0) {
          startCount = oldCount;
          found = true;
          break;
        }
        state.pos += count;
        continue;
      }
      if (res.can_open) {
        stack.push(count);
      }
      state.pos += count;
      continue;
    }
    state.parser.skipToken(state);
  }
  if (!found) {
    state.pos = start;
    return false;
  }
  state.posMax = state.pos;
  state.pos = start + startCount;
  if (!silent) {
    if (startCount === 2 || startCount === 3) {
      state.push({ type: "strong_open", level: state.level++ });
    }
    if (startCount === 1 || startCount === 3) {
      state.push({ type: "em_open", level: state.level++ });
    }
    state.parser.tokenize(state);
    if (startCount === 1 || startCount === 3) {
      state.push({ type: "em_close", level: --state.level });
    }
    if (startCount === 2 || startCount === 3) {
      state.push({ type: "strong_close", level: --state.level });
    }
  }
  state.pos = state.posMax + startCount;
  state.posMax = max;
  return true;
}
var UNESCAPE_RE = /\\([ \\!"#$%&'()*+,.\/:;<=>?@[\]^_`{|}~-])/g;
function sub(state, silent) {
  var found, content, max = state.posMax, start = state.pos;
  if (state.src.charCodeAt(start) !== 126) {
    return false;
  }
  if (silent) {
    return false;
  }
  if (start + 2 >= max) {
    return false;
  }
  if (state.level >= state.options.maxNesting) {
    return false;
  }
  state.pos = start + 1;
  while (state.pos < max) {
    if (state.src.charCodeAt(state.pos) === 126) {
      found = true;
      break;
    }
    state.parser.skipToken(state);
  }
  if (!found || start + 1 === state.pos) {
    state.pos = start;
    return false;
  }
  content = state.src.slice(start + 1, state.pos);
  if (content.match(/(^|[^\\])(\\\\)*\s/)) {
    state.pos = start;
    return false;
  }
  state.posMax = state.pos;
  state.pos = start + 1;
  if (!silent) {
    state.push({
      type: "sub",
      level: state.level,
      content: content.replace(UNESCAPE_RE, "$1")
    });
  }
  state.pos = state.posMax + 1;
  state.posMax = max;
  return true;
}
var UNESCAPE_RE$1 = /\\([ \\!"#$%&'()*+,.\/:;<=>?@[\]^_`{|}~-])/g;
function sup(state, silent) {
  var found, content, max = state.posMax, start = state.pos;
  if (state.src.charCodeAt(start) !== 94) {
    return false;
  }
  if (silent) {
    return false;
  }
  if (start + 2 >= max) {
    return false;
  }
  if (state.level >= state.options.maxNesting) {
    return false;
  }
  state.pos = start + 1;
  while (state.pos < max) {
    if (state.src.charCodeAt(state.pos) === 94) {
      found = true;
      break;
    }
    state.parser.skipToken(state);
  }
  if (!found || start + 1 === state.pos) {
    state.pos = start;
    return false;
  }
  content = state.src.slice(start + 1, state.pos);
  if (content.match(/(^|[^\\])(\\\\)*\s/)) {
    state.pos = start;
    return false;
  }
  state.posMax = state.pos;
  state.pos = start + 1;
  if (!silent) {
    state.push({
      type: "sup",
      level: state.level,
      content: content.replace(UNESCAPE_RE$1, "$1")
    });
  }
  state.pos = state.posMax + 1;
  state.posMax = max;
  return true;
}
function links(state, silent) {
  var labelStart, labelEnd, label, href, title, pos, ref, code2, isImage = false, oldPos = state.pos, max = state.posMax, start = state.pos, marker = state.src.charCodeAt(start);
  if (marker === 33) {
    isImage = true;
    marker = state.src.charCodeAt(++start);
  }
  if (marker !== 91) {
    return false;
  }
  if (state.level >= state.options.maxNesting) {
    return false;
  }
  labelStart = start + 1;
  labelEnd = parseLinkLabel(state, start);
  if (labelEnd < 0) {
    return false;
  }
  pos = labelEnd + 1;
  if (pos < max && state.src.charCodeAt(pos) === 40) {
    pos++;
    for (; pos < max; pos++) {
      code2 = state.src.charCodeAt(pos);
      if (code2 !== 32 && code2 !== 10) {
        break;
      }
    }
    if (pos >= max) {
      return false;
    }
    start = pos;
    if (parseLinkDestination(state, pos)) {
      href = state.linkContent;
      pos = state.pos;
    } else {
      href = "";
    }
    start = pos;
    for (; pos < max; pos++) {
      code2 = state.src.charCodeAt(pos);
      if (code2 !== 32 && code2 !== 10) {
        break;
      }
    }
    if (pos < max && start !== pos && parseLinkTitle(state, pos)) {
      title = state.linkContent;
      pos = state.pos;
      for (; pos < max; pos++) {
        code2 = state.src.charCodeAt(pos);
        if (code2 !== 32 && code2 !== 10) {
          break;
        }
      }
    } else {
      title = "";
    }
    if (pos >= max || state.src.charCodeAt(pos) !== 41) {
      state.pos = oldPos;
      return false;
    }
    pos++;
  } else {
    if (state.linkLevel > 0) {
      return false;
    }
    for (; pos < max; pos++) {
      code2 = state.src.charCodeAt(pos);
      if (code2 !== 32 && code2 !== 10) {
        break;
      }
    }
    if (pos < max && state.src.charCodeAt(pos) === 91) {
      start = pos + 1;
      pos = parseLinkLabel(state, pos);
      if (pos >= 0) {
        label = state.src.slice(start, pos++);
      } else {
        pos = start - 1;
      }
    }
    if (!label) {
      if (typeof label === "undefined") {
        pos = labelEnd + 1;
      }
      label = state.src.slice(labelStart, labelEnd);
    }
    ref = state.env.references[normalizeReference(label)];
    if (!ref) {
      state.pos = oldPos;
      return false;
    }
    href = ref.href;
    title = ref.title;
  }
  if (!silent) {
    state.pos = labelStart;
    state.posMax = labelEnd;
    if (isImage) {
      state.push({
        type: "image",
        src: href,
        title,
        alt: state.src.substr(labelStart, labelEnd - labelStart),
        level: state.level
      });
    } else {
      state.push({
        type: "link_open",
        href,
        title,
        level: state.level++
      });
      state.linkLevel++;
      state.parser.tokenize(state);
      state.linkLevel--;
      state.push({ type: "link_close", level: --state.level });
    }
  }
  state.pos = pos;
  state.posMax = max;
  return true;
}
function footnote_inline(state, silent) {
  var labelStart, labelEnd, footnoteId, oldLength, max = state.posMax, start = state.pos;
  if (start + 2 >= max) {
    return false;
  }
  if (state.src.charCodeAt(start) !== 94) {
    return false;
  }
  if (state.src.charCodeAt(start + 1) !== 91) {
    return false;
  }
  if (state.level >= state.options.maxNesting) {
    return false;
  }
  labelStart = start + 2;
  labelEnd = parseLinkLabel(state, start + 1);
  if (labelEnd < 0) {
    return false;
  }
  if (!silent) {
    if (!state.env.footnotes) {
      state.env.footnotes = {};
    }
    if (!state.env.footnotes.list) {
      state.env.footnotes.list = [];
    }
    footnoteId = state.env.footnotes.list.length;
    state.pos = labelStart;
    state.posMax = labelEnd;
    state.push({
      type: "footnote_ref",
      id: footnoteId,
      level: state.level
    });
    state.linkLevel++;
    oldLength = state.tokens.length;
    state.parser.tokenize(state);
    state.env.footnotes.list[footnoteId] = { tokens: state.tokens.splice(oldLength) };
    state.linkLevel--;
  }
  state.pos = labelEnd + 1;
  state.posMax = max;
  return true;
}
function footnote_ref(state, silent) {
  var label, pos, footnoteId, footnoteSubId, max = state.posMax, start = state.pos;
  if (start + 3 > max) {
    return false;
  }
  if (!state.env.footnotes || !state.env.footnotes.refs) {
    return false;
  }
  if (state.src.charCodeAt(start) !== 91) {
    return false;
  }
  if (state.src.charCodeAt(start + 1) !== 94) {
    return false;
  }
  if (state.level >= state.options.maxNesting) {
    return false;
  }
  for (pos = start + 2; pos < max; pos++) {
    if (state.src.charCodeAt(pos) === 32) {
      return false;
    }
    if (state.src.charCodeAt(pos) === 10) {
      return false;
    }
    if (state.src.charCodeAt(pos) === 93) {
      break;
    }
  }
  if (pos === start + 2) {
    return false;
  }
  if (pos >= max) {
    return false;
  }
  pos++;
  label = state.src.slice(start + 2, pos - 1);
  if (typeof state.env.footnotes.refs[":" + label] === "undefined") {
    return false;
  }
  if (!silent) {
    if (!state.env.footnotes.list) {
      state.env.footnotes.list = [];
    }
    if (state.env.footnotes.refs[":" + label] < 0) {
      footnoteId = state.env.footnotes.list.length;
      state.env.footnotes.list[footnoteId] = { label, count: 0 };
      state.env.footnotes.refs[":" + label] = footnoteId;
    } else {
      footnoteId = state.env.footnotes.refs[":" + label];
    }
    footnoteSubId = state.env.footnotes.list[footnoteId].count;
    state.env.footnotes.list[footnoteId].count++;
    state.push({
      type: "footnote_ref",
      id: footnoteId,
      subId: footnoteSubId,
      level: state.level
    });
  }
  state.pos = pos;
  state.posMax = max;
  return true;
}
var url_schemas = [
  "coap",
  "doi",
  "javascript",
  "aaa",
  "aaas",
  "about",
  "acap",
  "cap",
  "cid",
  "crid",
  "data",
  "dav",
  "dict",
  "dns",
  "file",
  "ftp",
  "geo",
  "go",
  "gopher",
  "h323",
  "http",
  "https",
  "iax",
  "icap",
  "im",
  "imap",
  "info",
  "ipp",
  "iris",
  "iris.beep",
  "iris.xpc",
  "iris.xpcs",
  "iris.lwz",
  "ldap",
  "mailto",
  "mid",
  "msrp",
  "msrps",
  "mtqp",
  "mupdate",
  "news",
  "nfs",
  "ni",
  "nih",
  "nntp",
  "opaquelocktoken",
  "pop",
  "pres",
  "rtsp",
  "service",
  "session",
  "shttp",
  "sieve",
  "sip",
  "sips",
  "sms",
  "snmp",
  "soap.beep",
  "soap.beeps",
  "tag",
  "tel",
  "telnet",
  "tftp",
  "thismessage",
  "tn3270",
  "tip",
  "tv",
  "urn",
  "vemmi",
  "ws",
  "wss",
  "xcon",
  "xcon-userid",
  "xmlrpc.beep",
  "xmlrpc.beeps",
  "xmpp",
  "z39.50r",
  "z39.50s",
  "adiumxtra",
  "afp",
  "afs",
  "aim",
  "apt",
  "attachment",
  "aw",
  "beshare",
  "bitcoin",
  "bolo",
  "callto",
  "chrome",
  "chrome-extension",
  "com-eventbrite-attendee",
  "content",
  "cvs",
  "dlna-playsingle",
  "dlna-playcontainer",
  "dtn",
  "dvb",
  "ed2k",
  "facetime",
  "feed",
  "finger",
  "fish",
  "gg",
  "git",
  "gizmoproject",
  "gtalk",
  "hcp",
  "icon",
  "ipn",
  "irc",
  "irc6",
  "ircs",
  "itms",
  "jar",
  "jms",
  "keyparc",
  "lastfm",
  "ldaps",
  "magnet",
  "maps",
  "market",
  "message",
  "mms",
  "ms-help",
  "msnim",
  "mumble",
  "mvn",
  "notes",
  "oid",
  "palm",
  "paparazzi",
  "platform",
  "proxy",
  "psyc",
  "query",
  "res",
  "resource",
  "rmi",
  "rsync",
  "rtmp",
  "secondlife",
  "sftp",
  "sgn",
  "skype",
  "smb",
  "soldat",
  "spotify",
  "ssh",
  "steam",
  "svn",
  "teamspeak",
  "things",
  "udp",
  "unreal",
  "ut2004",
  "ventrilo",
  "view-source",
  "webcal",
  "wtai",
  "wyciwyg",
  "xfire",
  "xri",
  "ymsgr"
];
var EMAIL_RE = /^<([a-zA-Z0-9.!#$%&'*+\/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*)>/;
var AUTOLINK_RE = /^<([a-zA-Z.\-]{1,25}):([^<>\x00-\x20]*)>/;
function autolink(state, silent) {
  var tail, linkMatch, emailMatch, url, fullUrl, pos = state.pos;
  if (state.src.charCodeAt(pos) !== 60) {
    return false;
  }
  tail = state.src.slice(pos);
  if (tail.indexOf(">") < 0) {
    return false;
  }
  linkMatch = tail.match(AUTOLINK_RE);
  if (linkMatch) {
    if (url_schemas.indexOf(linkMatch[1].toLowerCase()) < 0) {
      return false;
    }
    url = linkMatch[0].slice(1, -1);
    fullUrl = normalizeLink(url);
    if (!state.parser.validateLink(url)) {
      return false;
    }
    if (!silent) {
      state.push({
        type: "link_open",
        href: fullUrl,
        level: state.level
      });
      state.push({
        type: "text",
        content: url,
        level: state.level + 1
      });
      state.push({ type: "link_close", level: state.level });
    }
    state.pos += linkMatch[0].length;
    return true;
  }
  emailMatch = tail.match(EMAIL_RE);
  if (emailMatch) {
    url = emailMatch[0].slice(1, -1);
    fullUrl = normalizeLink("mailto:" + url);
    if (!state.parser.validateLink(fullUrl)) {
      return false;
    }
    if (!silent) {
      state.push({
        type: "link_open",
        href: fullUrl,
        level: state.level
      });
      state.push({
        type: "text",
        content: url,
        level: state.level + 1
      });
      state.push({ type: "link_close", level: state.level });
    }
    state.pos += emailMatch[0].length;
    return true;
  }
  return false;
}
function replace$1(regex, options) {
  regex = regex.source;
  options = options || "";
  return function self(name, val) {
    if (!name) {
      return new RegExp(regex, options);
    }
    val = val.source || val;
    regex = regex.replace(name, val);
    return self;
  };
}
var attr_name = /[a-zA-Z_:][a-zA-Z0-9:._-]*/;
var unquoted = /[^"'=<>`\x00-\x20]+/;
var single_quoted = /'[^']*'/;
var double_quoted = /"[^"]*"/;
var attr_value = replace$1(/(?:unquoted|single_quoted|double_quoted)/)("unquoted", unquoted)("single_quoted", single_quoted)("double_quoted", double_quoted)();
var attribute = replace$1(/(?:\s+attr_name(?:\s*=\s*attr_value)?)/)("attr_name", attr_name)("attr_value", attr_value)();
var open_tag = replace$1(/<[A-Za-z][A-Za-z0-9]*attribute*\s*\/?>/)("attribute", attribute)();
var close_tag = /<\/[A-Za-z][A-Za-z0-9]*\s*>/;
var comment = /<!---->|<!--(?:-?[^>-])(?:-?[^-])*-->/;
var processing = /<[?].*?[?]>/;
var declaration = /<![A-Z]+\s+[^>]*>/;
var cdata = /<!\[CDATA\[[\s\S]*?\]\]>/;
var HTML_TAG_RE = replace$1(/^(?:open_tag|close_tag|comment|processing|declaration|cdata)/)("open_tag", open_tag)("close_tag", close_tag)("comment", comment)("processing", processing)("declaration", declaration)("cdata", cdata)();
function isLetter$2(ch) {
  var lc = ch | 32;
  return lc >= 97 && lc <= 122;
}
function htmltag(state, silent) {
  var ch, match, max, pos = state.pos;
  if (!state.options.html) {
    return false;
  }
  max = state.posMax;
  if (state.src.charCodeAt(pos) !== 60 || pos + 2 >= max) {
    return false;
  }
  ch = state.src.charCodeAt(pos + 1);
  if (ch !== 33 && ch !== 63 && ch !== 47 && !isLetter$2(ch)) {
    return false;
  }
  match = state.src.slice(pos).match(HTML_TAG_RE);
  if (!match) {
    return false;
  }
  if (!silent) {
    state.push({
      type: "htmltag",
      content: state.src.slice(pos, pos + match[0].length),
      level: state.level
    });
  }
  state.pos += match[0].length;
  return true;
}
var DIGITAL_RE = /^&#((?:x[a-f0-9]{1,8}|[0-9]{1,8}));/i;
var NAMED_RE = /^&([a-z][a-z0-9]{1,31});/i;
function entity(state, silent) {
  var ch, code2, match, pos = state.pos, max = state.posMax;
  if (state.src.charCodeAt(pos) !== 38) {
    return false;
  }
  if (pos + 1 < max) {
    ch = state.src.charCodeAt(pos + 1);
    if (ch === 35) {
      match = state.src.slice(pos).match(DIGITAL_RE);
      if (match) {
        if (!silent) {
          code2 = match[1][0].toLowerCase() === "x" ? parseInt(match[1].slice(1), 16) : parseInt(match[1], 10);
          state.pending += isValidEntityCode(code2) ? fromCodePoint(code2) : fromCodePoint(65533);
        }
        state.pos += match[0].length;
        return true;
      }
    } else {
      match = state.src.slice(pos).match(NAMED_RE);
      if (match) {
        var decoded = decodeEntity(match[1]);
        if (match[1] !== decoded) {
          if (!silent) {
            state.pending += decoded;
          }
          state.pos += match[0].length;
          return true;
        }
      }
    }
  }
  if (!silent) {
    state.pending += "&";
  }
  state.pos++;
  return true;
}
var _rules$2 = [
  ["text", text2],
  ["newline", newline],
  ["escape", escape],
  ["backticks", backticks],
  ["del", del],
  ["ins", ins],
  ["mark", mark],
  ["emphasis", emphasis],
  ["sub", sub],
  ["sup", sup],
  ["links", links],
  ["footnote_inline", footnote_inline],
  ["footnote_ref", footnote_ref],
  ["autolink", autolink],
  ["htmltag", htmltag],
  ["entity", entity]
];
function ParserInline() {
  this.ruler = new Ruler();
  for (var i2 = 0; i2 < _rules$2.length; i2++) {
    this.ruler.push(_rules$2[i2][0], _rules$2[i2][1]);
  }
  this.validateLink = validateLink;
}
ParserInline.prototype.skipToken = function(state) {
  var rules2 = this.ruler.getRules("");
  var len = rules2.length;
  var pos = state.pos;
  var i2, cached_pos;
  if ((cached_pos = state.cacheGet(pos)) > 0) {
    state.pos = cached_pos;
    return;
  }
  for (i2 = 0; i2 < len; i2++) {
    if (rules2[i2](state, true)) {
      state.cacheSet(pos, state.pos);
      return;
    }
  }
  state.pos++;
  state.cacheSet(pos, state.pos);
};
ParserInline.prototype.tokenize = function(state) {
  var rules2 = this.ruler.getRules("");
  var len = rules2.length;
  var end = state.posMax;
  var ok, i2;
  while (state.pos < end) {
    for (i2 = 0; i2 < len; i2++) {
      ok = rules2[i2](state, false);
      if (ok) {
        break;
      }
    }
    if (ok) {
      if (state.pos >= end) {
        break;
      }
      continue;
    }
    state.pending += state.src[state.pos++];
  }
  if (state.pending) {
    state.pushPending();
  }
};
ParserInline.prototype.parse = function(str, options, env, outTokens) {
  var state = new StateInline(str, this, options, env, outTokens);
  this.tokenize(state);
};
function validateLink(url) {
  var BAD_PROTOCOLS = ["vbscript", "javascript", "file", "data"];
  var str = url.trim().toLowerCase();
  str = replaceEntities(str);
  if (str.indexOf(":") !== -1 && BAD_PROTOCOLS.indexOf(str.split(":")[0]) !== -1) {
    return false;
  }
  return true;
}
var defaultConfig = {
  options: {
    html: false,
    // Enable HTML tags in source
    xhtmlOut: false,
    // Use '/' to close single tags (<br />)
    breaks: false,
    // Convert '\n' in paragraphs into <br>
    langPrefix: "language-",
    // CSS language prefix for fenced blocks
    linkTarget: "",
    // set target to open link in
    // Enable some language-neutral replacements + quotes beautification
    typographer: false,
    // Double + single quotes replacement pairs, when typographer enabled,
    // and smartquotes on. Set doubles to '«»' for Russian, '„“' for German.
    quotes: "\u201C\u201D\u2018\u2019",
    // Highlighter function. Should return escaped HTML,
    // or '' if input not changed
    //
    // function (/*str, lang*/) { return ''; }
    //
    highlight: null,
    maxNesting: 20
    // Internal protection, recursion limit
  },
  components: {
    core: {
      rules: [
        "block",
        "inline",
        "references",
        "replacements",
        "smartquotes",
        "references",
        "abbr2",
        "footnote_tail"
      ]
    },
    block: {
      rules: [
        "blockquote",
        "code",
        "fences",
        "footnote",
        "heading",
        "hr",
        "htmlblock",
        "lheading",
        "list",
        "paragraph",
        "table"
      ]
    },
    inline: {
      rules: [
        "autolink",
        "backticks",
        "del",
        "emphasis",
        "entity",
        "escape",
        "footnote_ref",
        "htmltag",
        "links",
        "newline",
        "text"
      ]
    }
  }
};
var fullConfig = {
  options: {
    html: false,
    // Enable HTML tags in source
    xhtmlOut: false,
    // Use '/' to close single tags (<br />)
    breaks: false,
    // Convert '\n' in paragraphs into <br>
    langPrefix: "language-",
    // CSS language prefix for fenced blocks
    linkTarget: "",
    // set target to open link in
    // Enable some language-neutral replacements + quotes beautification
    typographer: false,
    // Double + single quotes replacement pairs, when typographer enabled,
    // and smartquotes on. Set doubles to '«»' for Russian, '„“' for German.
    quotes: "\u201C\u201D\u2018\u2019",
    // Highlighter function. Should return escaped HTML,
    // or '' if input not changed
    //
    // function (/*str, lang*/) { return ''; }
    //
    highlight: null,
    maxNesting: 20
    // Internal protection, recursion limit
  },
  components: {
    // Don't restrict core/block/inline rules
    core: {},
    block: {},
    inline: {}
  }
};
var commonmarkConfig = {
  options: {
    html: true,
    // Enable HTML tags in source
    xhtmlOut: true,
    // Use '/' to close single tags (<br />)
    breaks: false,
    // Convert '\n' in paragraphs into <br>
    langPrefix: "language-",
    // CSS language prefix for fenced blocks
    linkTarget: "",
    // set target to open link in
    // Enable some language-neutral replacements + quotes beautification
    typographer: false,
    // Double + single quotes replacement pairs, when typographer enabled,
    // and smartquotes on. Set doubles to '«»' for Russian, '„“' for German.
    quotes: "\u201C\u201D\u2018\u2019",
    // Highlighter function. Should return escaped HTML,
    // or '' if input not changed
    //
    // function (/*str, lang*/) { return ''; }
    //
    highlight: null,
    maxNesting: 20
    // Internal protection, recursion limit
  },
  components: {
    core: {
      rules: [
        "block",
        "inline",
        "references",
        "abbr2"
      ]
    },
    block: {
      rules: [
        "blockquote",
        "code",
        "fences",
        "heading",
        "hr",
        "htmlblock",
        "lheading",
        "list",
        "paragraph"
      ]
    },
    inline: {
      rules: [
        "autolink",
        "backticks",
        "emphasis",
        "entity",
        "escape",
        "htmltag",
        "links",
        "newline",
        "text"
      ]
    }
  }
};
var config = {
  "default": defaultConfig,
  "full": fullConfig,
  "commonmark": commonmarkConfig
};
function StateCore(instance, str, env) {
  this.src = str;
  this.env = env;
  this.options = instance.options;
  this.tokens = [];
  this.inlineMode = false;
  this.inline = instance.inline;
  this.block = instance.block;
  this.renderer = instance.renderer;
  this.typographer = instance.typographer;
}
function Remarkable(preset, options) {
  if (typeof preset !== "string") {
    options = preset;
    preset = "default";
  }
  if (options && options.linkify != null) {
    console.warn(
      "linkify option is removed. Use linkify plugin instead:\n\nimport Remarkable from 'remarkable';\nimport linkify from 'remarkable/linkify';\nnew Remarkable().use(linkify)\n"
    );
  }
  this.inline = new ParserInline();
  this.block = new ParserBlock();
  this.core = new Core();
  this.renderer = new Renderer();
  this.ruler = new Ruler();
  this.options = {};
  this.configure(config[preset]);
  this.set(options || {});
}
Remarkable.prototype.set = function(options) {
  assign(this.options, options);
};
Remarkable.prototype.configure = function(presets) {
  var self = this;
  if (!presets) {
    throw new Error("Wrong `remarkable` preset, check name/content");
  }
  if (presets.options) {
    self.set(presets.options);
  }
  if (presets.components) {
    Object.keys(presets.components).forEach(function(name) {
      if (presets.components[name].rules) {
        self[name].ruler.enable(presets.components[name].rules, true);
      }
    });
  }
};
Remarkable.prototype.use = function(plugin, options) {
  plugin(this, options);
  return this;
};
Remarkable.prototype.parse = function(str, env) {
  var state = new StateCore(this, str, env);
  this.core.process(state);
  return state.tokens;
};
Remarkable.prototype.render = function(str, env) {
  env = env || {};
  return this.renderer.render(this.parse(str, env), this.options, env);
};
Remarkable.prototype.parseInline = function(str, env) {
  var state = new StateCore(this, str, env);
  state.inlineMode = true;
  this.core.process(state);
  return state.tokens;
};
Remarkable.prototype.renderInline = function(str, env) {
  env = env || {};
  return this.renderer.render(this.parseInline(str, env), this.options, env);
};

// ../../node_modules/.pnpm/autolinker@3.16.2/node_modules/autolinker/dist/es2015/version.js
var version = "3.16.2";

// ../../node_modules/.pnpm/autolinker@3.16.2/node_modules/autolinker/dist/es2015/utils.js
function defaults(dest, src) {
  for (var prop in src) {
    if (src.hasOwnProperty(prop) && dest[prop] === void 0) {
      dest[prop] = src[prop];
    }
  }
  return dest;
}
function ellipsis(str, truncateLen, ellipsisChars) {
  var ellipsisLength;
  if (str.length > truncateLen) {
    if (ellipsisChars == null) {
      ellipsisChars = "&hellip;";
      ellipsisLength = 3;
    } else {
      ellipsisLength = ellipsisChars.length;
    }
    str = str.substring(0, truncateLen - ellipsisLength) + ellipsisChars;
  }
  return str;
}
function indexOf(arr, element) {
  if (Array.prototype.indexOf) {
    return arr.indexOf(element);
  } else {
    for (var i2 = 0, len = arr.length; i2 < len; i2++) {
      if (arr[i2] === element)
        return i2;
    }
    return -1;
  }
}
function remove(arr, fn) {
  for (var i2 = arr.length - 1; i2 >= 0; i2--) {
    if (fn(arr[i2]) === true) {
      arr.splice(i2, 1);
    }
  }
}
function splitAndCapture(str, splitRegex) {
  if (!splitRegex.global)
    throw new Error("`splitRegex` must have the 'g' flag set");
  var result = [], lastIdx = 0, match;
  while (match = splitRegex.exec(str)) {
    result.push(str.substring(lastIdx, match.index));
    result.push(match[0]);
    lastIdx = match.index + match[0].length;
  }
  result.push(str.substring(lastIdx));
  return result;
}
function throwUnhandledCaseError(theValue) {
  throw new Error("Unhandled case for value: '".concat(theValue, "'"));
}

// ../../node_modules/.pnpm/autolinker@3.16.2/node_modules/autolinker/dist/es2015/html-tag.js
var HtmlTag = (
  /** @class */
  (function() {
    function HtmlTag2(cfg) {
      if (cfg === void 0) {
        cfg = {};
      }
      this.tagName = "";
      this.attrs = {};
      this.innerHTML = "";
      this.whitespaceRegex = /\s+/;
      this.tagName = cfg.tagName || "";
      this.attrs = cfg.attrs || {};
      this.innerHTML = cfg.innerHtml || cfg.innerHTML || "";
    }
    HtmlTag2.prototype.setTagName = function(tagName) {
      this.tagName = tagName;
      return this;
    };
    HtmlTag2.prototype.getTagName = function() {
      return this.tagName || "";
    };
    HtmlTag2.prototype.setAttr = function(attrName, attrValue) {
      var tagAttrs = this.getAttrs();
      tagAttrs[attrName] = attrValue;
      return this;
    };
    HtmlTag2.prototype.getAttr = function(attrName) {
      return this.getAttrs()[attrName];
    };
    HtmlTag2.prototype.setAttrs = function(attrs) {
      Object.assign(this.getAttrs(), attrs);
      return this;
    };
    HtmlTag2.prototype.getAttrs = function() {
      return this.attrs || (this.attrs = {});
    };
    HtmlTag2.prototype.setClass = function(cssClass) {
      return this.setAttr("class", cssClass);
    };
    HtmlTag2.prototype.addClass = function(cssClass) {
      var classAttr = this.getClass(), whitespaceRegex = this.whitespaceRegex, classes = !classAttr ? [] : classAttr.split(whitespaceRegex), newClasses = cssClass.split(whitespaceRegex), newClass;
      while (newClass = newClasses.shift()) {
        if (indexOf(classes, newClass) === -1) {
          classes.push(newClass);
        }
      }
      this.getAttrs()["class"] = classes.join(" ");
      return this;
    };
    HtmlTag2.prototype.removeClass = function(cssClass) {
      var classAttr = this.getClass(), whitespaceRegex = this.whitespaceRegex, classes = !classAttr ? [] : classAttr.split(whitespaceRegex), removeClasses = cssClass.split(whitespaceRegex), removeClass;
      while (classes.length && (removeClass = removeClasses.shift())) {
        var idx = indexOf(classes, removeClass);
        if (idx !== -1) {
          classes.splice(idx, 1);
        }
      }
      this.getAttrs()["class"] = classes.join(" ");
      return this;
    };
    HtmlTag2.prototype.getClass = function() {
      return this.getAttrs()["class"] || "";
    };
    HtmlTag2.prototype.hasClass = function(cssClass) {
      return (" " + this.getClass() + " ").indexOf(" " + cssClass + " ") !== -1;
    };
    HtmlTag2.prototype.setInnerHTML = function(html) {
      this.innerHTML = html;
      return this;
    };
    HtmlTag2.prototype.setInnerHtml = function(html) {
      return this.setInnerHTML(html);
    };
    HtmlTag2.prototype.getInnerHTML = function() {
      return this.innerHTML || "";
    };
    HtmlTag2.prototype.getInnerHtml = function() {
      return this.getInnerHTML();
    };
    HtmlTag2.prototype.toAnchorString = function() {
      var tagName = this.getTagName(), attrsStr = this.buildAttrsStr();
      attrsStr = attrsStr ? " " + attrsStr : "";
      return ["<", tagName, attrsStr, ">", this.getInnerHtml(), "</", tagName, ">"].join("");
    };
    HtmlTag2.prototype.buildAttrsStr = function() {
      if (!this.attrs)
        return "";
      var attrs = this.getAttrs(), attrsArr = [];
      for (var prop in attrs) {
        if (attrs.hasOwnProperty(prop)) {
          attrsArr.push(prop + '="' + attrs[prop] + '"');
        }
      }
      return attrsArr.join(" ");
    };
    return HtmlTag2;
  })()
);

// ../../node_modules/.pnpm/autolinker@3.16.2/node_modules/autolinker/dist/es2015/truncate/truncate-smart.js
function truncateSmart(url, truncateLen, ellipsisChars) {
  var ellipsisLengthBeforeParsing;
  var ellipsisLength;
  if (ellipsisChars == null) {
    ellipsisChars = "&hellip;";
    ellipsisLength = 3;
    ellipsisLengthBeforeParsing = 8;
  } else {
    ellipsisLength = ellipsisChars.length;
    ellipsisLengthBeforeParsing = ellipsisChars.length;
  }
  var parse_url = function(url2) {
    var urlObj2 = {};
    var urlSub = url2;
    var match = urlSub.match(/^([a-z]+):\/\//i);
    if (match) {
      urlObj2.scheme = match[1];
      urlSub = urlSub.substr(match[0].length);
    }
    match = urlSub.match(/^(.*?)(?=(\?|#|\/|$))/i);
    if (match) {
      urlObj2.host = match[1];
      urlSub = urlSub.substr(match[0].length);
    }
    match = urlSub.match(/^\/(.*?)(?=(\?|#|$))/i);
    if (match) {
      urlObj2.path = match[1];
      urlSub = urlSub.substr(match[0].length);
    }
    match = urlSub.match(/^\?(.*?)(?=(#|$))/i);
    if (match) {
      urlObj2.query = match[1];
      urlSub = urlSub.substr(match[0].length);
    }
    match = urlSub.match(/^#(.*?)$/i);
    if (match) {
      urlObj2.fragment = match[1];
    }
    return urlObj2;
  };
  var buildUrl = function(urlObj2) {
    var url2 = "";
    if (urlObj2.scheme && urlObj2.host) {
      url2 += urlObj2.scheme + "://";
    }
    if (urlObj2.host) {
      url2 += urlObj2.host;
    }
    if (urlObj2.path) {
      url2 += "/" + urlObj2.path;
    }
    if (urlObj2.query) {
      url2 += "?" + urlObj2.query;
    }
    if (urlObj2.fragment) {
      url2 += "#" + urlObj2.fragment;
    }
    return url2;
  };
  var buildSegment = function(segment, remainingAvailableLength3) {
    var remainingAvailableLengthHalf = remainingAvailableLength3 / 2, startOffset = Math.ceil(remainingAvailableLengthHalf), endOffset = -1 * Math.floor(remainingAvailableLengthHalf), end2 = "";
    if (endOffset < 0) {
      end2 = segment.substr(endOffset);
    }
    return segment.substr(0, startOffset) + ellipsisChars + end2;
  };
  if (url.length <= truncateLen) {
    return url;
  }
  var availableLength = truncateLen - ellipsisLength;
  var urlObj = parse_url(url);
  if (urlObj.query) {
    var matchQuery = urlObj.query.match(/^(.*?)(?=(\?|\#))(.*?)$/i);
    if (matchQuery) {
      urlObj.query = urlObj.query.substr(0, matchQuery[1].length);
      url = buildUrl(urlObj);
    }
  }
  if (url.length <= truncateLen) {
    return url;
  }
  if (urlObj.host) {
    urlObj.host = urlObj.host.replace(/^www\./, "");
    url = buildUrl(urlObj);
  }
  if (url.length <= truncateLen) {
    return url;
  }
  var str = "";
  if (urlObj.host) {
    str += urlObj.host;
  }
  if (str.length >= availableLength) {
    if (urlObj.host.length == truncateLen) {
      return (urlObj.host.substr(0, truncateLen - ellipsisLength) + ellipsisChars).substr(0, availableLength + ellipsisLengthBeforeParsing);
    }
    return buildSegment(str, availableLength).substr(0, availableLength + ellipsisLengthBeforeParsing);
  }
  var pathAndQuery = "";
  if (urlObj.path) {
    pathAndQuery += "/" + urlObj.path;
  }
  if (urlObj.query) {
    pathAndQuery += "?" + urlObj.query;
  }
  if (pathAndQuery) {
    if ((str + pathAndQuery).length >= availableLength) {
      if ((str + pathAndQuery).length == truncateLen) {
        return (str + pathAndQuery).substr(0, truncateLen);
      }
      var remainingAvailableLength = availableLength - str.length;
      return (str + buildSegment(pathAndQuery, remainingAvailableLength)).substr(0, availableLength + ellipsisLengthBeforeParsing);
    } else {
      str += pathAndQuery;
    }
  }
  if (urlObj.fragment) {
    var fragment = "#" + urlObj.fragment;
    if ((str + fragment).length >= availableLength) {
      if ((str + fragment).length == truncateLen) {
        return (str + fragment).substr(0, truncateLen);
      }
      var remainingAvailableLength2 = availableLength - str.length;
      return (str + buildSegment(fragment, remainingAvailableLength2)).substr(0, availableLength + ellipsisLengthBeforeParsing);
    } else {
      str += fragment;
    }
  }
  if (urlObj.scheme && urlObj.host) {
    var scheme = urlObj.scheme + "://";
    if ((str + scheme).length < availableLength) {
      return (scheme + str).substr(0, truncateLen);
    }
  }
  if (str.length <= truncateLen) {
    return str;
  }
  var end = "";
  if (availableLength > 0) {
    end = str.substr(-1 * Math.floor(availableLength / 2));
  }
  return (str.substr(0, Math.ceil(availableLength / 2)) + ellipsisChars + end).substr(0, availableLength + ellipsisLengthBeforeParsing);
}

// ../../node_modules/.pnpm/autolinker@3.16.2/node_modules/autolinker/dist/es2015/truncate/truncate-middle.js
function truncateMiddle(url, truncateLen, ellipsisChars) {
  if (url.length <= truncateLen) {
    return url;
  }
  var ellipsisLengthBeforeParsing;
  var ellipsisLength;
  if (ellipsisChars == null) {
    ellipsisChars = "&hellip;";
    ellipsisLengthBeforeParsing = 8;
    ellipsisLength = 3;
  } else {
    ellipsisLengthBeforeParsing = ellipsisChars.length;
    ellipsisLength = ellipsisChars.length;
  }
  var availableLength = truncateLen - ellipsisLength;
  var end = "";
  if (availableLength > 0) {
    end = url.substr(-1 * Math.floor(availableLength / 2));
  }
  return (url.substr(0, Math.ceil(availableLength / 2)) + ellipsisChars + end).substr(0, availableLength + ellipsisLengthBeforeParsing);
}

// ../../node_modules/.pnpm/autolinker@3.16.2/node_modules/autolinker/dist/es2015/truncate/truncate-end.js
function truncateEnd(anchorText, truncateLen, ellipsisChars) {
  return ellipsis(anchorText, truncateLen, ellipsisChars);
}

// ../../node_modules/.pnpm/autolinker@3.16.2/node_modules/autolinker/dist/es2015/anchor-tag-builder.js
var AnchorTagBuilder = (
  /** @class */
  (function() {
    function AnchorTagBuilder2(cfg) {
      if (cfg === void 0) {
        cfg = {};
      }
      this.newWindow = false;
      this.truncate = {};
      this.className = "";
      this.newWindow = cfg.newWindow || false;
      this.truncate = cfg.truncate || {};
      this.className = cfg.className || "";
    }
    AnchorTagBuilder2.prototype.build = function(match) {
      return new HtmlTag({
        tagName: "a",
        attrs: this.createAttrs(match),
        innerHtml: this.processAnchorText(match.getAnchorText())
      });
    };
    AnchorTagBuilder2.prototype.createAttrs = function(match) {
      var attrs = {
        href: match.getAnchorHref()
        // we'll always have the `href` attribute
      };
      var cssClass = this.createCssClass(match);
      if (cssClass) {
        attrs["class"] = cssClass;
      }
      if (this.newWindow) {
        attrs["target"] = "_blank";
        attrs["rel"] = "noopener noreferrer";
      }
      if (this.truncate) {
        if (this.truncate.length && this.truncate.length < match.getAnchorText().length) {
          attrs["title"] = match.getAnchorHref();
        }
      }
      return attrs;
    };
    AnchorTagBuilder2.prototype.createCssClass = function(match) {
      var className = this.className;
      if (!className) {
        return "";
      } else {
        var returnClasses = [className], cssClassSuffixes = match.getCssClassSuffixes();
        for (var i2 = 0, len = cssClassSuffixes.length; i2 < len; i2++) {
          returnClasses.push(className + "-" + cssClassSuffixes[i2]);
        }
        return returnClasses.join(" ");
      }
    };
    AnchorTagBuilder2.prototype.processAnchorText = function(anchorText) {
      anchorText = this.doTruncate(anchorText);
      return anchorText;
    };
    AnchorTagBuilder2.prototype.doTruncate = function(anchorText) {
      var truncate = this.truncate;
      if (!truncate || !truncate.length)
        return anchorText;
      var truncateLength = truncate.length, truncateLocation = truncate.location;
      if (truncateLocation === "smart") {
        return truncateSmart(anchorText, truncateLength);
      } else if (truncateLocation === "middle") {
        return truncateMiddle(anchorText, truncateLength);
      } else {
        return truncateEnd(anchorText, truncateLength);
      }
    };
    return AnchorTagBuilder2;
  })()
);

// ../../node_modules/.pnpm/autolinker@3.16.2/node_modules/autolinker/dist/es2015/match/match.js
var Match = (
  /** @class */
  (function() {
    function Match2(cfg) {
      this.__jsduckDummyDocProp = null;
      this.matchedText = "";
      this.offset = 0;
      this.tagBuilder = cfg.tagBuilder;
      this.matchedText = cfg.matchedText;
      this.offset = cfg.offset;
    }
    Match2.prototype.getMatchedText = function() {
      return this.matchedText;
    };
    Match2.prototype.setOffset = function(offset) {
      this.offset = offset;
    };
    Match2.prototype.getOffset = function() {
      return this.offset;
    };
    Match2.prototype.getCssClassSuffixes = function() {
      return [this.getType()];
    };
    Match2.prototype.buildTag = function() {
      return this.tagBuilder.build(this);
    };
    return Match2;
  })()
);

// ../../node_modules/.pnpm/tslib@2.8.1/node_modules/tslib/tslib.es6.mjs
var extendStatics = function(d, b) {
  extendStatics = Object.setPrototypeOf || { __proto__: [] } instanceof Array && function(d2, b2) {
    d2.__proto__ = b2;
  } || function(d2, b2) {
    for (var p2 in b2) if (Object.prototype.hasOwnProperty.call(b2, p2)) d2[p2] = b2[p2];
  };
  return extendStatics(d, b);
};
function __extends(d, b) {
  if (typeof b !== "function" && b !== null)
    throw new TypeError("Class extends value " + String(b) + " is not a constructor or null");
  extendStatics(d, b);
  function __() {
    this.constructor = d;
  }
  d.prototype = b === null ? Object.create(b) : (__.prototype = b.prototype, new __());
}
var __assign = function() {
  __assign = Object.assign || function __assign2(t) {
    for (var s, i2 = 1, n = arguments.length; i2 < n; i2++) {
      s = arguments[i2];
      for (var p2 in s) if (Object.prototype.hasOwnProperty.call(s, p2)) t[p2] = s[p2];
    }
    return t;
  };
  return __assign.apply(this, arguments);
};

// ../../node_modules/.pnpm/autolinker@3.16.2/node_modules/autolinker/dist/es2015/match/email-match.js
var EmailMatch = (
  /** @class */
  (function(_super) {
    __extends(EmailMatch2, _super);
    function EmailMatch2(cfg) {
      var _this = _super.call(this, cfg) || this;
      _this.email = "";
      _this.email = cfg.email;
      return _this;
    }
    EmailMatch2.prototype.getType = function() {
      return "email";
    };
    EmailMatch2.prototype.getEmail = function() {
      return this.email;
    };
    EmailMatch2.prototype.getAnchorHref = function() {
      return "mailto:" + this.email;
    };
    EmailMatch2.prototype.getAnchorText = function() {
      return this.email;
    };
    return EmailMatch2;
  })(Match)
);

// ../../node_modules/.pnpm/autolinker@3.16.2/node_modules/autolinker/dist/es2015/match/hashtag-match.js
var HashtagMatch = (
  /** @class */
  (function(_super) {
    __extends(HashtagMatch2, _super);
    function HashtagMatch2(cfg) {
      var _this = _super.call(this, cfg) || this;
      _this.serviceName = "";
      _this.hashtag = "";
      _this.serviceName = cfg.serviceName;
      _this.hashtag = cfg.hashtag;
      return _this;
    }
    HashtagMatch2.prototype.getType = function() {
      return "hashtag";
    };
    HashtagMatch2.prototype.getServiceName = function() {
      return this.serviceName;
    };
    HashtagMatch2.prototype.getHashtag = function() {
      return this.hashtag;
    };
    HashtagMatch2.prototype.getAnchorHref = function() {
      var serviceName = this.serviceName, hashtag = this.hashtag;
      switch (serviceName) {
        case "twitter":
          return "https://twitter.com/hashtag/" + hashtag;
        case "facebook":
          return "https://www.facebook.com/hashtag/" + hashtag;
        case "instagram":
          return "https://instagram.com/explore/tags/" + hashtag;
        case "tiktok":
          return "https://www.tiktok.com/tag/" + hashtag;
        default:
          throw new Error("Unknown service name to point hashtag to: " + serviceName);
      }
    };
    HashtagMatch2.prototype.getAnchorText = function() {
      return "#" + this.hashtag;
    };
    return HashtagMatch2;
  })(Match)
);

// ../../node_modules/.pnpm/autolinker@3.16.2/node_modules/autolinker/dist/es2015/match/mention-match.js
var MentionMatch = (
  /** @class */
  (function(_super) {
    __extends(MentionMatch2, _super);
    function MentionMatch2(cfg) {
      var _this = _super.call(this, cfg) || this;
      _this.serviceName = "twitter";
      _this.mention = "";
      _this.mention = cfg.mention;
      _this.serviceName = cfg.serviceName;
      return _this;
    }
    MentionMatch2.prototype.getType = function() {
      return "mention";
    };
    MentionMatch2.prototype.getMention = function() {
      return this.mention;
    };
    MentionMatch2.prototype.getServiceName = function() {
      return this.serviceName;
    };
    MentionMatch2.prototype.getAnchorHref = function() {
      switch (this.serviceName) {
        case "twitter":
          return "https://twitter.com/" + this.mention;
        case "instagram":
          return "https://instagram.com/" + this.mention;
        case "soundcloud":
          return "https://soundcloud.com/" + this.mention;
        case "tiktok":
          return "https://www.tiktok.com/@" + this.mention;
        default:
          throw new Error("Unknown service name to point mention to: " + this.serviceName);
      }
    };
    MentionMatch2.prototype.getAnchorText = function() {
      return "@" + this.mention;
    };
    MentionMatch2.prototype.getCssClassSuffixes = function() {
      var cssClassSuffixes = _super.prototype.getCssClassSuffixes.call(this), serviceName = this.getServiceName();
      if (serviceName) {
        cssClassSuffixes.push(serviceName);
      }
      return cssClassSuffixes;
    };
    return MentionMatch2;
  })(Match)
);

// ../../node_modules/.pnpm/autolinker@3.16.2/node_modules/autolinker/dist/es2015/match/phone-match.js
var PhoneMatch = (
  /** @class */
  (function(_super) {
    __extends(PhoneMatch2, _super);
    function PhoneMatch2(cfg) {
      var _this = _super.call(this, cfg) || this;
      _this.number = "";
      _this.plusSign = false;
      _this.number = cfg.number;
      _this.plusSign = cfg.plusSign;
      return _this;
    }
    PhoneMatch2.prototype.getType = function() {
      return "phone";
    };
    PhoneMatch2.prototype.getPhoneNumber = function() {
      return this.number;
    };
    PhoneMatch2.prototype.getNumber = function() {
      return this.getPhoneNumber();
    };
    PhoneMatch2.prototype.getAnchorHref = function() {
      return "tel:" + (this.plusSign ? "+" : "") + this.number;
    };
    PhoneMatch2.prototype.getAnchorText = function() {
      return this.matchedText;
    };
    return PhoneMatch2;
  })(Match)
);

// ../../node_modules/.pnpm/autolinker@3.16.2/node_modules/autolinker/dist/es2015/match/url-match.js
var UrlMatch = (
  /** @class */
  (function(_super) {
    __extends(UrlMatch2, _super);
    function UrlMatch2(cfg) {
      var _this = _super.call(this, cfg) || this;
      _this.url = "";
      _this.urlMatchType = "scheme";
      _this.protocolUrlMatch = false;
      _this.protocolRelativeMatch = false;
      _this.stripPrefix = {
        scheme: true,
        www: true
      };
      _this.stripTrailingSlash = true;
      _this.decodePercentEncoding = true;
      _this.schemePrefixRegex = /^(https?:\/\/)?/i;
      _this.wwwPrefixRegex = /^(https?:\/\/)?(www\.)?/i;
      _this.protocolRelativeRegex = /^\/\//;
      _this.protocolPrepended = false;
      _this.urlMatchType = cfg.urlMatchType;
      _this.url = cfg.url;
      _this.protocolUrlMatch = cfg.protocolUrlMatch;
      _this.protocolRelativeMatch = cfg.protocolRelativeMatch;
      _this.stripPrefix = cfg.stripPrefix;
      _this.stripTrailingSlash = cfg.stripTrailingSlash;
      _this.decodePercentEncoding = cfg.decodePercentEncoding;
      return _this;
    }
    UrlMatch2.prototype.getType = function() {
      return "url";
    };
    UrlMatch2.prototype.getUrlMatchType = function() {
      return this.urlMatchType;
    };
    UrlMatch2.prototype.getUrl = function() {
      var url = this.url;
      if (!this.protocolRelativeMatch && !this.protocolUrlMatch && !this.protocolPrepended) {
        url = this.url = "http://" + url;
        this.protocolPrepended = true;
      }
      return url;
    };
    UrlMatch2.prototype.getAnchorHref = function() {
      var url = this.getUrl();
      return url.replace(/&amp;/g, "&");
    };
    UrlMatch2.prototype.getAnchorText = function() {
      var anchorText = this.getMatchedText();
      if (this.protocolRelativeMatch) {
        anchorText = this.stripProtocolRelativePrefix(anchorText);
      }
      if (this.stripPrefix.scheme) {
        anchorText = this.stripSchemePrefix(anchorText);
      }
      if (this.stripPrefix.www) {
        anchorText = this.stripWwwPrefix(anchorText);
      }
      if (this.stripTrailingSlash) {
        anchorText = this.removeTrailingSlash(anchorText);
      }
      if (this.decodePercentEncoding) {
        anchorText = this.removePercentEncoding(anchorText);
      }
      return anchorText;
    };
    UrlMatch2.prototype.stripSchemePrefix = function(url) {
      return url.replace(this.schemePrefixRegex, "");
    };
    UrlMatch2.prototype.stripWwwPrefix = function(url) {
      return url.replace(this.wwwPrefixRegex, "$1");
    };
    UrlMatch2.prototype.stripProtocolRelativePrefix = function(text3) {
      return text3.replace(this.protocolRelativeRegex, "");
    };
    UrlMatch2.prototype.removeTrailingSlash = function(anchorText) {
      if (anchorText.charAt(anchorText.length - 1) === "/") {
        anchorText = anchorText.slice(0, -1);
      }
      return anchorText;
    };
    UrlMatch2.prototype.removePercentEncoding = function(anchorText) {
      var preProcessedEntityAnchorText = anchorText.replace(/%22/gi, "&quot;").replace(/%26/gi, "&amp;").replace(/%27/gi, "&#39;").replace(/%3C/gi, "&lt;").replace(/%3E/gi, "&gt;");
      try {
        return decodeURIComponent(preProcessedEntityAnchorText);
      } catch (e) {
        return preProcessedEntityAnchorText;
      }
    };
    return UrlMatch2;
  })(Match)
);

// ../../node_modules/.pnpm/autolinker@3.16.2/node_modules/autolinker/dist/es2015/matcher/matcher.js
var Matcher = (
  /** @class */
  /* @__PURE__ */ (function() {
    function Matcher2(cfg) {
      this.__jsduckDummyDocProp = null;
      this.tagBuilder = cfg.tagBuilder;
    }
    return Matcher2;
  })()
);

// ../../node_modules/.pnpm/autolinker@3.16.2/node_modules/autolinker/dist/es2015/regex-lib.js
var letterRe = /[A-Za-z]/;
var digitRe = /[\d]/;
var nonDigitRe = /[\D]/;
var whitespaceRe = /\s/;
var quoteRe = /['"]/;
var controlCharsRe = /[\x00-\x1F\x7F]/;
var alphaCharsStr = /A-Za-z\xAA\xB5\xBA\xC0-\xD6\xD8-\xF6\xF8-\u02C1\u02C6-\u02D1\u02E0-\u02E4\u02EC\u02EE\u0370-\u0374\u0376\u0377\u037A-\u037D\u037F\u0386\u0388-\u038A\u038C\u038E-\u03A1\u03A3-\u03F5\u03F7-\u0481\u048A-\u052F\u0531-\u0556\u0559\u0561-\u0587\u05D0-\u05EA\u05F0-\u05F2\u0620-\u064A\u066E\u066F\u0671-\u06D3\u06D5\u06E5\u06E6\u06EE\u06EF\u06FA-\u06FC\u06FF\u0710\u0712-\u072F\u074D-\u07A5\u07B1\u07CA-\u07EA\u07F4\u07F5\u07FA\u0800-\u0815\u081A\u0824\u0828\u0840-\u0858\u08A0-\u08B4\u08B6-\u08BD\u0904-\u0939\u093D\u0950\u0958-\u0961\u0971-\u0980\u0985-\u098C\u098F\u0990\u0993-\u09A8\u09AA-\u09B0\u09B2\u09B6-\u09B9\u09BD\u09CE\u09DC\u09DD\u09DF-\u09E1\u09F0\u09F1\u0A05-\u0A0A\u0A0F\u0A10\u0A13-\u0A28\u0A2A-\u0A30\u0A32\u0A33\u0A35\u0A36\u0A38\u0A39\u0A59-\u0A5C\u0A5E\u0A72-\u0A74\u0A85-\u0A8D\u0A8F-\u0A91\u0A93-\u0AA8\u0AAA-\u0AB0\u0AB2\u0AB3\u0AB5-\u0AB9\u0ABD\u0AD0\u0AE0\u0AE1\u0AF9\u0B05-\u0B0C\u0B0F\u0B10\u0B13-\u0B28\u0B2A-\u0B30\u0B32\u0B33\u0B35-\u0B39\u0B3D\u0B5C\u0B5D\u0B5F-\u0B61\u0B71\u0B83\u0B85-\u0B8A\u0B8E-\u0B90\u0B92-\u0B95\u0B99\u0B9A\u0B9C\u0B9E\u0B9F\u0BA3\u0BA4\u0BA8-\u0BAA\u0BAE-\u0BB9\u0BD0\u0C05-\u0C0C\u0C0E-\u0C10\u0C12-\u0C28\u0C2A-\u0C39\u0C3D\u0C58-\u0C5A\u0C60\u0C61\u0C80\u0C85-\u0C8C\u0C8E-\u0C90\u0C92-\u0CA8\u0CAA-\u0CB3\u0CB5-\u0CB9\u0CBD\u0CDE\u0CE0\u0CE1\u0CF1\u0CF2\u0D05-\u0D0C\u0D0E-\u0D10\u0D12-\u0D3A\u0D3D\u0D4E\u0D54-\u0D56\u0D5F-\u0D61\u0D7A-\u0D7F\u0D85-\u0D96\u0D9A-\u0DB1\u0DB3-\u0DBB\u0DBD\u0DC0-\u0DC6\u0E01-\u0E30\u0E32\u0E33\u0E40-\u0E46\u0E81\u0E82\u0E84\u0E87\u0E88\u0E8A\u0E8D\u0E94-\u0E97\u0E99-\u0E9F\u0EA1-\u0EA3\u0EA5\u0EA7\u0EAA\u0EAB\u0EAD-\u0EB0\u0EB2\u0EB3\u0EBD\u0EC0-\u0EC4\u0EC6\u0EDC-\u0EDF\u0F00\u0F40-\u0F47\u0F49-\u0F6C\u0F88-\u0F8C\u1000-\u102A\u103F\u1050-\u1055\u105A-\u105D\u1061\u1065\u1066\u106E-\u1070\u1075-\u1081\u108E\u10A0-\u10C5\u10C7\u10CD\u10D0-\u10FA\u10FC-\u1248\u124A-\u124D\u1250-\u1256\u1258\u125A-\u125D\u1260-\u1288\u128A-\u128D\u1290-\u12B0\u12B2-\u12B5\u12B8-\u12BE\u12C0\u12C2-\u12C5\u12C8-\u12D6\u12D8-\u1310\u1312-\u1315\u1318-\u135A\u1380-\u138F\u13A0-\u13F5\u13F8-\u13FD\u1401-\u166C\u166F-\u167F\u1681-\u169A\u16A0-\u16EA\u16F1-\u16F8\u1700-\u170C\u170E-\u1711\u1720-\u1731\u1740-\u1751\u1760-\u176C\u176E-\u1770\u1780-\u17B3\u17D7\u17DC\u1820-\u1877\u1880-\u1884\u1887-\u18A8\u18AA\u18B0-\u18F5\u1900-\u191E\u1950-\u196D\u1970-\u1974\u1980-\u19AB\u19B0-\u19C9\u1A00-\u1A16\u1A20-\u1A54\u1AA7\u1B05-\u1B33\u1B45-\u1B4B\u1B83-\u1BA0\u1BAE\u1BAF\u1BBA-\u1BE5\u1C00-\u1C23\u1C4D-\u1C4F\u1C5A-\u1C7D\u1C80-\u1C88\u1CE9-\u1CEC\u1CEE-\u1CF1\u1CF5\u1CF6\u1D00-\u1DBF\u1E00-\u1F15\u1F18-\u1F1D\u1F20-\u1F45\u1F48-\u1F4D\u1F50-\u1F57\u1F59\u1F5B\u1F5D\u1F5F-\u1F7D\u1F80-\u1FB4\u1FB6-\u1FBC\u1FBE\u1FC2-\u1FC4\u1FC6-\u1FCC\u1FD0-\u1FD3\u1FD6-\u1FDB\u1FE0-\u1FEC\u1FF2-\u1FF4\u1FF6-\u1FFC\u2071\u207F\u2090-\u209C\u2102\u2107\u210A-\u2113\u2115\u2119-\u211D\u2124\u2126\u2128\u212A-\u212D\u212F-\u2139\u213C-\u213F\u2145-\u2149\u214E\u2183\u2184\u2C00-\u2C2E\u2C30-\u2C5E\u2C60-\u2CE4\u2CEB-\u2CEE\u2CF2\u2CF3\u2D00-\u2D25\u2D27\u2D2D\u2D30-\u2D67\u2D6F\u2D80-\u2D96\u2DA0-\u2DA6\u2DA8-\u2DAE\u2DB0-\u2DB6\u2DB8-\u2DBE\u2DC0-\u2DC6\u2DC8-\u2DCE\u2DD0-\u2DD6\u2DD8-\u2DDE\u2E2F\u3005\u3006\u3031-\u3035\u303B\u303C\u3041-\u3096\u309D-\u309F\u30A1-\u30FA\u30FC-\u30FF\u3105-\u312D\u3131-\u318E\u31A0-\u31BA\u31F0-\u31FF\u3400-\u4DB5\u4E00-\u9FD5\uA000-\uA48C\uA4D0-\uA4FD\uA500-\uA60C\uA610-\uA61F\uA62A\uA62B\uA640-\uA66E\uA67F-\uA69D\uA6A0-\uA6E5\uA717-\uA71F\uA722-\uA788\uA78B-\uA7AE\uA7B0-\uA7B7\uA7F7-\uA801\uA803-\uA805\uA807-\uA80A\uA80C-\uA822\uA840-\uA873\uA882-\uA8B3\uA8F2-\uA8F7\uA8FB\uA8FD\uA90A-\uA925\uA930-\uA946\uA960-\uA97C\uA984-\uA9B2\uA9CF\uA9E0-\uA9E4\uA9E6-\uA9EF\uA9FA-\uA9FE\uAA00-\uAA28\uAA40-\uAA42\uAA44-\uAA4B\uAA60-\uAA76\uAA7A\uAA7E-\uAAAF\uAAB1\uAAB5\uAAB6\uAAB9-\uAABD\uAAC0\uAAC2\uAADB-\uAADD\uAAE0-\uAAEA\uAAF2-\uAAF4\uAB01-\uAB06\uAB09-\uAB0E\uAB11-\uAB16\uAB20-\uAB26\uAB28-\uAB2E\uAB30-\uAB5A\uAB5C-\uAB65\uAB70-\uABE2\uAC00-\uD7A3\uD7B0-\uD7C6\uD7CB-\uD7FB\uF900-\uFA6D\uFA70-\uFAD9\uFB00-\uFB06\uFB13-\uFB17\uFB1D\uFB1F-\uFB28\uFB2A-\uFB36\uFB38-\uFB3C\uFB3E\uFB40\uFB41\uFB43\uFB44\uFB46-\uFBB1\uFBD3-\uFD3D\uFD50-\uFD8F\uFD92-\uFDC7\uFDF0-\uFDFB\uFE70-\uFE74\uFE76-\uFEFC\uFF21-\uFF3A\uFF41-\uFF5A\uFF66-\uFFBE\uFFC2-\uFFC7\uFFCA-\uFFCF\uFFD2-\uFFD7\uFFDA-\uFFDC/.source;
var emojiStr = /\u2700-\u27bf\udde6-\uddff\ud800-\udbff\udc00-\udfff\ufe0e\ufe0f\u0300-\u036f\ufe20-\ufe23\u20d0-\u20f0\ud83c\udffb-\udfff\u200d\u3299\u3297\u303d\u3030\u24c2\ud83c\udd70-\udd71\udd7e-\udd7f\udd8e\udd91-\udd9a\udde6-\uddff\ude01-\ude02\ude1a\ude2f\ude32-\ude3a\ude50-\ude51\u203c\u2049\u25aa-\u25ab\u25b6\u25c0\u25fb-\u25fe\u00a9\u00ae\u2122\u2139\udc04\u2600-\u26FF\u2b05\u2b06\u2b07\u2b1b\u2b1c\u2b50\u2b55\u231a\u231b\u2328\u23cf\u23e9-\u23f3\u23f8-\u23fa\udccf\u2935\u2934\u2190-\u21ff/.source;
var marksStr = /\u0300-\u036F\u0483-\u0489\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED\u0711\u0730-\u074A\u07A6-\u07B0\u07EB-\u07F3\u0816-\u0819\u081B-\u0823\u0825-\u0827\u0829-\u082D\u0859-\u085B\u08D4-\u08E1\u08E3-\u0903\u093A-\u093C\u093E-\u094F\u0951-\u0957\u0962\u0963\u0981-\u0983\u09BC\u09BE-\u09C4\u09C7\u09C8\u09CB-\u09CD\u09D7\u09E2\u09E3\u0A01-\u0A03\u0A3C\u0A3E-\u0A42\u0A47\u0A48\u0A4B-\u0A4D\u0A51\u0A70\u0A71\u0A75\u0A81-\u0A83\u0ABC\u0ABE-\u0AC5\u0AC7-\u0AC9\u0ACB-\u0ACD\u0AE2\u0AE3\u0B01-\u0B03\u0B3C\u0B3E-\u0B44\u0B47\u0B48\u0B4B-\u0B4D\u0B56\u0B57\u0B62\u0B63\u0B82\u0BBE-\u0BC2\u0BC6-\u0BC8\u0BCA-\u0BCD\u0BD7\u0C00-\u0C03\u0C3E-\u0C44\u0C46-\u0C48\u0C4A-\u0C4D\u0C55\u0C56\u0C62\u0C63\u0C81-\u0C83\u0CBC\u0CBE-\u0CC4\u0CC6-\u0CC8\u0CCA-\u0CCD\u0CD5\u0CD6\u0CE2\u0CE3\u0D01-\u0D03\u0D3E-\u0D44\u0D46-\u0D48\u0D4A-\u0D4D\u0D57\u0D62\u0D63\u0D82\u0D83\u0DCA\u0DCF-\u0DD4\u0DD6\u0DD8-\u0DDF\u0DF2\u0DF3\u0E31\u0E34-\u0E3A\u0E47-\u0E4E\u0EB1\u0EB4-\u0EB9\u0EBB\u0EBC\u0EC8-\u0ECD\u0F18\u0F19\u0F35\u0F37\u0F39\u0F3E\u0F3F\u0F71-\u0F84\u0F86\u0F87\u0F8D-\u0F97\u0F99-\u0FBC\u0FC6\u102B-\u103E\u1056-\u1059\u105E-\u1060\u1062-\u1064\u1067-\u106D\u1071-\u1074\u1082-\u108D\u108F\u109A-\u109D\u135D-\u135F\u1712-\u1714\u1732-\u1734\u1752\u1753\u1772\u1773\u17B4-\u17D3\u17DD\u180B-\u180D\u1885\u1886\u18A9\u1920-\u192B\u1930-\u193B\u1A17-\u1A1B\u1A55-\u1A5E\u1A60-\u1A7C\u1A7F\u1AB0-\u1ABE\u1B00-\u1B04\u1B34-\u1B44\u1B6B-\u1B73\u1B80-\u1B82\u1BA1-\u1BAD\u1BE6-\u1BF3\u1C24-\u1C37\u1CD0-\u1CD2\u1CD4-\u1CE8\u1CED\u1CF2-\u1CF4\u1CF8\u1CF9\u1DC0-\u1DF5\u1DFB-\u1DFF\u20D0-\u20F0\u2CEF-\u2CF1\u2D7F\u2DE0-\u2DFF\u302A-\u302F\u3099\u309A\uA66F-\uA672\uA674-\uA67D\uA69E\uA69F\uA6F0\uA6F1\uA802\uA806\uA80B\uA823-\uA827\uA880\uA881\uA8B4-\uA8C5\uA8E0-\uA8F1\uA926-\uA92D\uA947-\uA953\uA980-\uA983\uA9B3-\uA9C0\uA9E5\uAA29-\uAA36\uAA43\uAA4C\uAA4D\uAA7B-\uAA7D\uAAB0\uAAB2-\uAAB4\uAAB7\uAAB8\uAABE\uAABF\uAAC1\uAAEB-\uAAEF\uAAF5\uAAF6\uABE3-\uABEA\uABEC\uABED\uFB1E\uFE00-\uFE0F\uFE20-\uFE2F/.source;
var alphaCharsAndMarksStr = alphaCharsStr + emojiStr + marksStr;
var decimalNumbersStr = /0-9\u0660-\u0669\u06F0-\u06F9\u07C0-\u07C9\u0966-\u096F\u09E6-\u09EF\u0A66-\u0A6F\u0AE6-\u0AEF\u0B66-\u0B6F\u0BE6-\u0BEF\u0C66-\u0C6F\u0CE6-\u0CEF\u0D66-\u0D6F\u0DE6-\u0DEF\u0E50-\u0E59\u0ED0-\u0ED9\u0F20-\u0F29\u1040-\u1049\u1090-\u1099\u17E0-\u17E9\u1810-\u1819\u1946-\u194F\u19D0-\u19D9\u1A80-\u1A89\u1A90-\u1A99\u1B50-\u1B59\u1BB0-\u1BB9\u1C40-\u1C49\u1C50-\u1C59\uA620-\uA629\uA8D0-\uA8D9\uA900-\uA909\uA9D0-\uA9D9\uA9F0-\uA9F9\uAA50-\uAA59\uABF0-\uABF9\uFF10-\uFF19/.source;
var alphaNumericCharsStr = alphaCharsAndMarksStr + decimalNumbersStr;
var alphaNumericAndMarksCharsStr = alphaCharsAndMarksStr + decimalNumbersStr;
var alphaNumericAndMarksCharRe = new RegExp("[".concat(alphaNumericAndMarksCharsStr, "]"));
var ipStr = "(?:[" + decimalNumbersStr + "]{1,3}\\.){3}[" + decimalNumbersStr + "]{1,3}";
var domainLabelStr = "[" + alphaNumericAndMarksCharsStr + "](?:[" + alphaNumericAndMarksCharsStr + "\\-_]{0,61}[" + alphaNumericAndMarksCharsStr + "])?";
var getDomainLabelStr = function(group) {
  return "(?=(" + domainLabelStr + "))\\" + group;
};
var getDomainNameStr = function(group) {
  return "(?:" + getDomainLabelStr(group) + "(?:\\." + getDomainLabelStr(group + 1) + "){0,126}|" + ipStr + ")";
};
var domainNameCharRegex = alphaNumericAndMarksCharRe;

// ../../node_modules/.pnpm/autolinker@3.16.2/node_modules/autolinker/dist/es2015/matcher/tld-regex.js
var tldRegex = /(?:xn--vermgensberatung-pwb|xn--vermgensberater-ctb|xn--clchc0ea0b2g2a9gcd|xn--w4r85el8fhu5dnra|northwesternmutual|travelersinsurance|vermögensberatung|xn--5su34j936bgsg|xn--bck1b9a5dre4c|xn--mgbah1a3hjkrd|xn--mgbai9azgqp6j|xn--mgberp4a5d4ar|xn--xkc2dl3a5ee0h|vermögensberater|xn--fzys8d69uvgm|xn--mgba7c0bbn0a|xn--mgbcpq6gpa1a|xn--xkc2al3hye2a|americanexpress|kerryproperties|sandvikcoromant|xn--i1b6b1a6a2e|xn--kcrx77d1x4a|xn--lgbbat1ad8j|xn--mgba3a4f16a|xn--mgbaakc7dvf|xn--mgbc0a9azcg|xn--nqv7fs00ema|americanfamily|bananarepublic|cancerresearch|cookingchannel|kerrylogistics|weatherchannel|xn--54b7fta0cc|xn--6qq986b3xl|xn--80aqecdr1a|xn--b4w605ferd|xn--fiq228c5hs|xn--h2breg3eve|xn--jlq480n2rg|xn--jlq61u9w7b|xn--mgba3a3ejt|xn--mgbaam7a8h|xn--mgbayh7gpa|xn--mgbbh1a71e|xn--mgbca7dzdo|xn--mgbi4ecexp|xn--mgbx4cd0ab|xn--rvc1e0am3e|international|lifeinsurance|travelchannel|wolterskluwer|xn--cckwcxetd|xn--eckvdtc9d|xn--fpcrj9c3d|xn--fzc2c9e2c|xn--h2brj9c8c|xn--tiq49xqyj|xn--yfro4i67o|xn--ygbi2ammx|construction|lplfinancial|scholarships|versicherung|xn--3e0b707e|xn--45br5cyl|xn--4dbrk0ce|xn--80adxhks|xn--80asehdb|xn--8y0a063a|xn--gckr3f0f|xn--mgb9awbf|xn--mgbab2bd|xn--mgbgu82a|xn--mgbpl2fh|xn--mgbt3dhd|xn--mk1bu44c|xn--ngbc5azd|xn--ngbe9e0a|xn--ogbpf8fl|xn--qcka1pmc|accountants|barclaycard|blackfriday|blockbuster|bridgestone|calvinklein|contractors|creditunion|engineering|enterprises|foodnetwork|investments|kerryhotels|lamborghini|motorcycles|olayangroup|photography|playstation|productions|progressive|redumbrella|williamhill|xn--11b4c3d|xn--1ck2e1b|xn--1qqw23a|xn--2scrj9c|xn--3bst00m|xn--3ds443g|xn--3hcrj9c|xn--42c2d9a|xn--45brj9c|xn--55qw42g|xn--6frz82g|xn--80ao21a|xn--9krt00a|xn--cck2b3b|xn--czr694b|xn--d1acj3b|xn--efvy88h|xn--fct429k|xn--fjq720a|xn--flw351e|xn--g2xx48c|xn--gecrj9c|xn--gk3at1e|xn--h2brj9c|xn--hxt814e|xn--imr513n|xn--j6w193g|xn--jvr189m|xn--kprw13d|xn--kpry57d|xn--mgbbh1a|xn--mgbtx2b|xn--mix891f|xn--nyqy26a|xn--otu796d|xn--pgbs0dh|xn--q9jyb4c|xn--rhqv96g|xn--rovu88b|xn--s9brj9c|xn--ses554g|xn--t60b56a|xn--vuq861b|xn--w4rs40l|xn--xhq521b|xn--zfr164b|சிங்கப்பூர்|accountant|apartments|associates|basketball|bnpparibas|boehringer|capitalone|consulting|creditcard|cuisinella|eurovision|extraspace|foundation|healthcare|immobilien|industries|management|mitsubishi|nextdirect|properties|protection|prudential|realestate|republican|restaurant|schaeffler|tatamotors|technology|university|vlaanderen|volkswagen|xn--30rr7y|xn--3pxu8k|xn--45q11c|xn--4gbrim|xn--55qx5d|xn--5tzm5g|xn--80aswg|xn--90a3ac|xn--9dbq2a|xn--9et52u|xn--c2br7g|xn--cg4bki|xn--czrs0t|xn--czru2d|xn--fiq64b|xn--fiqs8s|xn--fiqz9s|xn--io0a7i|xn--kput3i|xn--mxtq1m|xn--o3cw4h|xn--pssy2u|xn--q7ce6a|xn--unup4y|xn--wgbh1c|xn--wgbl6a|xn--y9a3aq|accenture|alfaromeo|allfinanz|amsterdam|analytics|aquarelle|barcelona|bloomberg|christmas|community|directory|education|equipment|fairwinds|financial|firestone|fresenius|frontdoor|furniture|goldpoint|hisamitsu|homedepot|homegoods|homesense|institute|insurance|kuokgroup|lancaster|landrover|lifestyle|marketing|marshalls|melbourne|microsoft|panasonic|passagens|pramerica|richardli|shangrila|solutions|statebank|statefarm|stockholm|travelers|vacations|xn--90ais|xn--c1avg|xn--d1alf|xn--e1a4c|xn--fhbei|xn--j1aef|xn--j1amh|xn--l1acc|xn--ngbrx|xn--nqv7f|xn--p1acf|xn--qxa6a|xn--tckwe|xn--vhquv|yodobashi|موريتانيا|abudhabi|airforce|allstate|attorney|barclays|barefoot|bargains|baseball|boutique|bradesco|broadway|brussels|builders|business|capetown|catering|catholic|cipriani|cityeats|cleaning|clinique|clothing|commbank|computer|delivery|deloitte|democrat|diamonds|discount|discover|download|engineer|ericsson|etisalat|exchange|feedback|fidelity|firmdale|football|frontier|goodyear|grainger|graphics|guardian|hdfcbank|helsinki|holdings|hospital|infiniti|ipiranga|istanbul|jpmorgan|lighting|lundbeck|marriott|maserati|mckinsey|memorial|merckmsd|mortgage|observer|partners|pharmacy|pictures|plumbing|property|redstone|reliance|saarland|samsclub|security|services|shopping|showtime|softbank|software|stcgroup|supplies|training|vanguard|ventures|verisign|woodside|xn--90ae|xn--node|xn--p1ai|xn--qxam|yokohama|السعودية|abogado|academy|agakhan|alibaba|android|athleta|auction|audible|auspost|avianca|banamex|bauhaus|bentley|bestbuy|booking|brother|bugatti|capital|caravan|careers|channel|charity|chintai|citadel|clubmed|college|cologne|comcast|company|compare|contact|cooking|corsica|country|coupons|courses|cricket|cruises|dentist|digital|domains|exposed|express|farmers|fashion|ferrari|ferrero|finance|fishing|fitness|flights|florist|flowers|forsale|frogans|fujitsu|gallery|genting|godaddy|grocery|guitars|hamburg|hangout|hitachi|holiday|hosting|hoteles|hotmail|hyundai|ismaili|jewelry|juniper|kitchen|komatsu|lacaixa|lanxess|lasalle|latrobe|leclerc|limited|lincoln|markets|monster|netbank|netflix|network|neustar|okinawa|oldnavy|organic|origins|philips|pioneer|politie|realtor|recipes|rentals|reviews|rexroth|samsung|sandvik|schmidt|schwarz|science|shiksha|singles|staples|storage|support|surgery|systems|temasek|theater|theatre|tickets|tiffany|toshiba|trading|walmart|wanggou|watches|weather|website|wedding|whoswho|windows|winners|xfinity|yamaxun|youtube|zuerich|католик|اتصالات|البحرين|الجزائر|العليان|پاکستان|كاثوليك|இந்தியா|abarth|abbott|abbvie|africa|agency|airbus|airtel|alipay|alsace|alstom|amazon|anquan|aramco|author|bayern|beauty|berlin|bharti|bostik|boston|broker|camera|career|casino|center|chanel|chrome|church|circle|claims|clinic|coffee|comsec|condos|coupon|credit|cruise|dating|datsun|dealer|degree|dental|design|direct|doctor|dunlop|dupont|durban|emerck|energy|estate|events|expert|family|flickr|futbol|gallup|garden|george|giving|global|google|gratis|health|hermes|hiphop|hockey|hotels|hughes|imamat|insure|intuit|jaguar|joburg|juegos|kaufen|kinder|kindle|kosher|lancia|latino|lawyer|lefrak|living|locker|london|luxury|madrid|maison|makeup|market|mattel|mobile|monash|mormon|moscow|museum|mutual|nagoya|natura|nissan|nissay|norton|nowruz|office|olayan|online|oracle|orange|otsuka|pfizer|photos|physio|pictet|quebec|racing|realty|reisen|repair|report|review|rocher|rogers|ryukyu|safety|sakura|sanofi|school|schule|search|secure|select|shouji|soccer|social|stream|studio|supply|suzuki|swatch|sydney|taipei|taobao|target|tattoo|tennis|tienda|tjmaxx|tkmaxx|toyota|travel|unicom|viajes|viking|villas|virgin|vision|voting|voyage|vuelos|walter|webcam|xihuan|yachts|yandex|zappos|москва|онлайн|ابوظبي|ارامكو|الاردن|المغرب|امارات|فلسطين|مليسيا|भारतम्|இலங்கை|ファッション|actor|adult|aetna|amfam|amica|apple|archi|audio|autos|azure|baidu|beats|bible|bingo|black|boats|bosch|build|canon|cards|chase|cheap|cisco|citic|click|cloud|coach|codes|crown|cymru|dabur|dance|deals|delta|drive|dubai|earth|edeka|email|epson|faith|fedex|final|forex|forum|gallo|games|gifts|gives|glass|globo|gmail|green|gripe|group|gucci|guide|homes|honda|horse|house|hyatt|ikano|irish|jetzt|koeln|kyoto|lamer|lease|legal|lexus|lilly|linde|lipsy|loans|locus|lotte|lotto|macys|mango|media|miami|money|movie|music|nexus|nikon|ninja|nokia|nowtv|omega|osaka|paris|parts|party|phone|photo|pizza|place|poker|praxi|press|prime|promo|quest|radio|rehab|reise|ricoh|rocks|rodeo|rugby|salon|sener|seven|sharp|shell|shoes|skype|sling|smart|smile|solar|space|sport|stada|store|study|style|sucks|swiss|tatar|tires|tirol|tmall|today|tokyo|tools|toray|total|tours|trade|trust|tunes|tushu|ubank|vegas|video|vodka|volvo|wales|watch|weber|weibo|works|world|xerox|yahoo|ישראל|ایران|بازار|بھارت|سودان|سورية|همراه|भारोत|संगठन|বাংলা|భారత్|ഭാരതം|嘉里大酒店|aarp|able|adac|aero|akdn|ally|amex|arab|army|arpa|arte|asda|asia|audi|auto|baby|band|bank|bbva|beer|best|bike|bing|blog|blue|bofa|bond|book|buzz|cafe|call|camp|care|cars|casa|case|cash|cbre|cern|chat|citi|city|club|cool|coop|cyou|data|date|dclk|deal|dell|desi|diet|dish|docs|dvag|erni|fage|fail|fans|farm|fast|fiat|fido|film|fire|fish|flir|food|ford|free|fund|game|gbiz|gent|ggee|gift|gmbh|gold|golf|goog|guge|guru|hair|haus|hdfc|help|here|hgtv|host|hsbc|icbc|ieee|imdb|immo|info|itau|java|jeep|jobs|jprs|kddi|kids|kiwi|kpmg|kred|land|lego|lgbt|lidl|life|like|limo|link|live|loan|loft|love|ltda|luxe|maif|meet|meme|menu|mini|mint|mobi|moda|moto|name|navy|news|next|nico|nike|ollo|open|page|pars|pccw|pics|ping|pink|play|plus|pohl|porn|post|prod|prof|qpon|read|reit|rent|rest|rich|room|rsvp|ruhr|safe|sale|sarl|save|saxo|scot|seat|seek|sexy|shaw|shia|shop|show|silk|sina|site|skin|sncf|sohu|song|sony|spot|star|surf|talk|taxi|team|tech|teva|tiaa|tips|town|toys|tube|vana|visa|viva|vivo|vote|voto|wang|weir|wien|wiki|wine|work|xbox|yoga|zara|zero|zone|дети|сайт|بارت|بيتك|ڀارت|تونس|شبكة|عراق|عمان|موقع|भारत|ভারত|ভাৰত|ਭਾਰਤ|ભારત|ଭାରତ|ಭಾರತ|ලංකා|アマゾン|グーグル|クラウド|ポイント|组织机构|電訊盈科|香格里拉|aaa|abb|abc|aco|ads|aeg|afl|aig|anz|aol|app|art|aws|axa|bar|bbc|bbt|bcg|bcn|bet|bid|bio|biz|bms|bmw|bom|boo|bot|box|buy|bzh|cab|cal|cam|car|cat|cba|cbn|cbs|ceo|cfa|cfd|com|cpa|crs|dad|day|dds|dev|dhl|diy|dnp|dog|dot|dtv|dvr|eat|eco|edu|esq|eus|fan|fit|fly|foo|fox|frl|ftr|fun|fyi|gal|gap|gay|gdn|gea|gle|gmo|gmx|goo|gop|got|gov|hbo|hiv|hkt|hot|how|ibm|ice|icu|ifm|inc|ing|ink|int|ist|itv|jcb|jio|jll|jmp|jnj|jot|joy|kfh|kia|kim|kpn|krd|lat|law|lds|llc|llp|lol|lpl|ltd|man|map|mba|med|men|mil|mit|mlb|mls|mma|moe|moi|mom|mov|msd|mtn|mtr|nab|nba|nec|net|new|nfl|ngo|nhk|now|nra|nrw|ntt|nyc|obi|one|ong|onl|ooo|org|ott|ovh|pay|pet|phd|pid|pin|pnc|pro|pru|pub|pwc|red|ren|ril|rio|rip|run|rwe|sap|sas|sbi|sbs|sca|scb|ses|sew|sex|sfr|ski|sky|soy|spa|srl|stc|tab|tax|tci|tdk|tel|thd|tjx|top|trv|tui|tvs|ubs|uno|uol|ups|vet|vig|vin|vip|wed|win|wme|wow|wtc|wtf|xin|xxx|xyz|you|yun|zip|бел|ком|қаз|мкд|мон|орг|рус|срб|укр|հայ|קום|عرب|قطر|كوم|مصر|कॉम|नेट|คอม|ไทย|ລາວ|ストア|セール|みんな|中文网|亚马逊|天主教|我爱你|新加坡|淡马锡|诺基亚|飞利浦|ac|ad|ae|af|ag|ai|al|am|ao|aq|ar|as|at|au|aw|ax|az|ba|bb|bd|be|bf|bg|bh|bi|bj|bm|bn|bo|br|bs|bt|bv|bw|by|bz|ca|cc|cd|cf|cg|ch|ci|ck|cl|cm|cn|co|cr|cu|cv|cw|cx|cy|cz|de|dj|dk|dm|do|dz|ec|ee|eg|er|es|et|eu|fi|fj|fk|fm|fo|fr|ga|gb|gd|ge|gf|gg|gh|gi|gl|gm|gn|gp|gq|gr|gs|gt|gu|gw|gy|hk|hm|hn|hr|ht|hu|id|ie|il|im|in|io|iq|ir|is|it|je|jm|jo|jp|ke|kg|kh|ki|km|kn|kp|kr|kw|ky|kz|la|lb|lc|li|lk|lr|ls|lt|lu|lv|ly|ma|mc|md|me|mg|mh|mk|ml|mm|mn|mo|mp|mq|mr|ms|mt|mu|mv|mw|mx|my|mz|na|nc|ne|nf|ng|ni|nl|no|np|nr|nu|nz|om|pa|pe|pf|pg|ph|pk|pl|pm|pn|pr|ps|pt|pw|py|qa|re|ro|rs|ru|rw|sa|sb|sc|sd|se|sg|sh|si|sj|sk|sl|sm|sn|so|sr|ss|st|su|sv|sx|sy|sz|tc|td|tf|tg|th|tj|tk|tl|tm|tn|to|tr|tt|tv|tw|tz|ua|ug|uk|us|uy|uz|va|vc|ve|vg|vi|vn|vu|wf|ws|ye|yt|za|zm|zw|ελ|ευ|бг|ею|рф|გე|닷넷|닷컴|삼성|한국|コム|世界|中信|中国|中國|企业|佛山|信息|健康|八卦|公司|公益|台湾|台灣|商城|商店|商标|嘉里|在线|大拿|娱乐|家電|广东|微博|慈善|手机|招聘|政务|政府|新闻|时尚|書籍|机构|游戏|澳門|点看|移动|网址|网店|网站|网络|联通|谷歌|购物|通販|集团|食品|餐厅|香港)/;

// ../../node_modules/.pnpm/autolinker@3.16.2/node_modules/autolinker/dist/es2015/matcher/email-matcher.js
var localPartCharRegex = new RegExp("[".concat(alphaNumericAndMarksCharsStr, "!#$%&'*+/=?^_`{|}~-]"));
var strictTldRegex = new RegExp("^".concat(tldRegex.source, "$"));
var EmailMatcher = (
  /** @class */
  (function(_super) {
    __extends(EmailMatcher2, _super);
    function EmailMatcher2() {
      var _this = _super !== null && _super.apply(this, arguments) || this;
      _this.localPartCharRegex = localPartCharRegex;
      _this.strictTldRegex = strictTldRegex;
      return _this;
    }
    EmailMatcher2.prototype.parseMatches = function(text3) {
      var tagBuilder = this.tagBuilder, localPartCharRegex2 = this.localPartCharRegex, strictTldRegex2 = this.strictTldRegex, matches = [], len = text3.length, noCurrentEmailMatch = new CurrentEmailMatch();
      var mailtoTransitions = {
        m: "a",
        a: "i",
        i: "l",
        l: "t",
        t: "o",
        o: ":"
      };
      var charIdx = 0, state = 0, currentEmailMatch = noCurrentEmailMatch;
      while (charIdx < len) {
        var char = text3.charAt(charIdx);
        switch (state) {
          case 0:
            stateNonEmailAddress(char);
            break;
          case 1:
            stateMailTo(text3.charAt(charIdx - 1), char);
            break;
          case 2:
            stateLocalPart(char);
            break;
          case 3:
            stateLocalPartDot(char);
            break;
          case 4:
            stateAtSign(char);
            break;
          case 5:
            stateDomainChar(char);
            break;
          case 6:
            stateDomainHyphen(char);
            break;
          case 7:
            stateDomainDot(char);
            break;
          default:
            throwUnhandledCaseError(state);
        }
        charIdx++;
      }
      captureMatchIfValidAndReset();
      return matches;
      function stateNonEmailAddress(char2) {
        if (char2 === "m") {
          beginEmailMatch(
            1
            /* Mailto */
          );
        } else if (localPartCharRegex2.test(char2)) {
          beginEmailMatch();
        } else ;
      }
      function stateMailTo(prevChar, char2) {
        if (prevChar === ":") {
          if (localPartCharRegex2.test(char2)) {
            state = 2;
            currentEmailMatch = new CurrentEmailMatch(__assign(__assign({}, currentEmailMatch), { hasMailtoPrefix: true }));
          } else {
            resetToNonEmailMatchState();
          }
        } else if (mailtoTransitions[prevChar] === char2) ; else if (localPartCharRegex2.test(char2)) {
          state = 2;
        } else if (char2 === ".") {
          state = 3;
        } else if (char2 === "@") {
          state = 4;
        } else {
          resetToNonEmailMatchState();
        }
      }
      function stateLocalPart(char2) {
        if (char2 === ".") {
          state = 3;
        } else if (char2 === "@") {
          state = 4;
        } else if (localPartCharRegex2.test(char2)) ; else {
          resetToNonEmailMatchState();
        }
      }
      function stateLocalPartDot(char2) {
        if (char2 === ".") {
          resetToNonEmailMatchState();
        } else if (char2 === "@") {
          resetToNonEmailMatchState();
        } else if (localPartCharRegex2.test(char2)) {
          state = 2;
        } else {
          resetToNonEmailMatchState();
        }
      }
      function stateAtSign(char2) {
        if (domainNameCharRegex.test(char2)) {
          state = 5;
        } else {
          resetToNonEmailMatchState();
        }
      }
      function stateDomainChar(char2) {
        if (char2 === ".") {
          state = 7;
        } else if (char2 === "-") {
          state = 6;
        } else if (domainNameCharRegex.test(char2)) ; else {
          captureMatchIfValidAndReset();
        }
      }
      function stateDomainHyphen(char2) {
        if (char2 === "-" || char2 === ".") {
          captureMatchIfValidAndReset();
        } else if (domainNameCharRegex.test(char2)) {
          state = 5;
        } else {
          captureMatchIfValidAndReset();
        }
      }
      function stateDomainDot(char2) {
        if (char2 === "." || char2 === "-") {
          captureMatchIfValidAndReset();
        } else if (domainNameCharRegex.test(char2)) {
          state = 5;
          currentEmailMatch = new CurrentEmailMatch(__assign(__assign({}, currentEmailMatch), { hasDomainDot: true }));
        } else {
          captureMatchIfValidAndReset();
        }
      }
      function beginEmailMatch(newState) {
        if (newState === void 0) {
          newState = 2;
        }
        state = newState;
        currentEmailMatch = new CurrentEmailMatch({ idx: charIdx });
      }
      function resetToNonEmailMatchState() {
        state = 0;
        currentEmailMatch = noCurrentEmailMatch;
      }
      function captureMatchIfValidAndReset() {
        if (currentEmailMatch.hasDomainDot) {
          var matchedText = text3.slice(currentEmailMatch.idx, charIdx);
          if (/[-.]$/.test(matchedText)) {
            matchedText = matchedText.slice(0, -1);
          }
          var emailAddress = currentEmailMatch.hasMailtoPrefix ? matchedText.slice("mailto:".length) : matchedText;
          if (doesEmailHaveValidTld(emailAddress)) {
            matches.push(new EmailMatch({
              tagBuilder,
              matchedText,
              offset: currentEmailMatch.idx,
              email: emailAddress
            }));
          }
        }
        resetToNonEmailMatchState();
        function doesEmailHaveValidTld(emailAddress2) {
          var emailAddressTld = emailAddress2.split(".").pop() || "";
          var emailAddressNormalized = emailAddressTld.toLowerCase();
          var isValidTld = strictTldRegex2.test(emailAddressNormalized);
          return isValidTld;
        }
      }
    };
    return EmailMatcher2;
  })(Matcher)
);
var CurrentEmailMatch = (
  /** @class */
  /* @__PURE__ */ (function() {
    function CurrentEmailMatch2(cfg) {
      if (cfg === void 0) {
        cfg = {};
      }
      this.idx = cfg.idx !== void 0 ? cfg.idx : -1;
      this.hasMailtoPrefix = !!cfg.hasMailtoPrefix;
      this.hasDomainDot = !!cfg.hasDomainDot;
    }
    return CurrentEmailMatch2;
  })()
);

// ../../node_modules/.pnpm/autolinker@3.16.2/node_modules/autolinker/dist/es2015/matcher/url-match-validator.js
var UrlMatchValidator = (
  /** @class */
  (function() {
    function UrlMatchValidator2() {
    }
    UrlMatchValidator2.isValid = function(urlMatch, protocolUrlMatch) {
      if (protocolUrlMatch && !this.isValidUriScheme(protocolUrlMatch) || this.urlMatchDoesNotHaveProtocolOrDot(urlMatch, protocolUrlMatch) || // At least one period ('.') must exist in the URL match for us to consider it an actual URL, *unless* it was a full protocol match (like 'http://localhost')
      this.urlMatchDoesNotHaveAtLeastOneWordChar(urlMatch, protocolUrlMatch) && // At least one letter character must exist in the domain name after a protocol match. Ex: skip over something like "git:1.0"
      !this.isValidIpAddress(urlMatch) || // Except if it's an IP address
      this.containsMultipleDots(urlMatch)) {
        return false;
      }
      return true;
    };
    UrlMatchValidator2.isValidIpAddress = function(uriSchemeMatch) {
      var newRegex = new RegExp(this.hasFullProtocolRegex.source + this.ipRegex.source);
      var uriScheme = uriSchemeMatch.match(newRegex);
      return uriScheme !== null;
    };
    UrlMatchValidator2.containsMultipleDots = function(urlMatch) {
      var stringBeforeSlash = urlMatch;
      if (this.hasFullProtocolRegex.test(urlMatch)) {
        stringBeforeSlash = urlMatch.split("://")[1];
      }
      return stringBeforeSlash.split("/")[0].indexOf("..") > -1;
    };
    UrlMatchValidator2.isValidUriScheme = function(uriSchemeMatch) {
      var uriSchemeMatchArr = uriSchemeMatch.match(this.uriSchemeRegex), uriScheme = uriSchemeMatchArr && uriSchemeMatchArr[0].toLowerCase();
      return uriScheme !== "javascript:" && uriScheme !== "vbscript:";
    };
    UrlMatchValidator2.urlMatchDoesNotHaveProtocolOrDot = function(urlMatch, protocolUrlMatch) {
      return !!urlMatch && (!protocolUrlMatch || !this.hasFullProtocolRegex.test(protocolUrlMatch)) && urlMatch.indexOf(".") === -1;
    };
    UrlMatchValidator2.urlMatchDoesNotHaveAtLeastOneWordChar = function(urlMatch, protocolUrlMatch) {
      if (urlMatch && protocolUrlMatch) {
        return !this.hasFullProtocolRegex.test(protocolUrlMatch) && !this.hasWordCharAfterProtocolRegex.test(urlMatch);
      } else {
        return false;
      }
    };
    UrlMatchValidator2.hasFullProtocolRegex = /^[A-Za-z][-.+A-Za-z0-9]*:\/\//;
    UrlMatchValidator2.uriSchemeRegex = /^[A-Za-z][-.+A-Za-z0-9]*:/;
    UrlMatchValidator2.hasWordCharAfterProtocolRegex = new RegExp(":[^\\s]*?[" + alphaCharsStr + "]");
    UrlMatchValidator2.ipRegex = /[0-9][0-9]?[0-9]?\.[0-9][0-9]?[0-9]?\.[0-9][0-9]?[0-9]?\.[0-9][0-9]?[0-9]?(:[0-9]*)?\/?$/;
    return UrlMatchValidator2;
  })()
);

// ../../node_modules/.pnpm/autolinker@3.16.2/node_modules/autolinker/dist/es2015/matcher/url-matcher.js
var matcherRegex = (function() {
  var schemeRegex = /(?:[A-Za-z][-.+A-Za-z0-9]{0,63}:(?![A-Za-z][-.+A-Za-z0-9]{0,63}:\/\/)(?!\d+\/?)(?:\/\/)?)/, wwwRegex = /(?:www\.)/, urlSuffixRegex = new RegExp("[/?#](?:[" + alphaNumericAndMarksCharsStr + "\\-+&@#/%=~_()|'$*\\[\\]{}?!:,.;^\u2713]*[" + alphaNumericAndMarksCharsStr + "\\-+&@#/%=~_()|'$*\\[\\]{}\u2713])?");
  return new RegExp([
    "(?:",
    "(",
    schemeRegex.source,
    getDomainNameStr(2),
    ")",
    "|",
    "(",
    "(//)?",
    wwwRegex.source,
    getDomainNameStr(6),
    ")",
    "|",
    "(",
    "(//)?",
    getDomainNameStr(10) + "\\.",
    tldRegex.source,
    "(?![-" + alphaNumericCharsStr + "])",
    ")",
    ")",
    "(?::[0-9]+)?",
    "(?:" + urlSuffixRegex.source + ")?"
    // match for path, query string, and/or hash anchor - optional
  ].join(""), "gi");
})();
var wordCharRegExp = new RegExp("[" + alphaNumericAndMarksCharsStr + "]");
var UrlMatcher = (
  /** @class */
  (function(_super) {
    __extends(UrlMatcher2, _super);
    function UrlMatcher2(cfg) {
      var _this = _super.call(this, cfg) || this;
      _this.stripPrefix = {
        scheme: true,
        www: true
      };
      _this.stripTrailingSlash = true;
      _this.decodePercentEncoding = true;
      _this.matcherRegex = matcherRegex;
      _this.wordCharRegExp = wordCharRegExp;
      _this.stripPrefix = cfg.stripPrefix;
      _this.stripTrailingSlash = cfg.stripTrailingSlash;
      _this.decodePercentEncoding = cfg.decodePercentEncoding;
      return _this;
    }
    UrlMatcher2.prototype.parseMatches = function(text3) {
      var matcherRegex2 = this.matcherRegex, stripPrefix = this.stripPrefix, stripTrailingSlash = this.stripTrailingSlash, decodePercentEncoding = this.decodePercentEncoding, tagBuilder = this.tagBuilder, matches = [], match;
      var _loop_1 = function() {
        var matchStr = match[0], schemeUrlMatch = match[1], wwwUrlMatch = match[4], wwwProtocolRelativeMatch = match[5], tldProtocolRelativeMatch = match[9], offset = match.index, protocolRelativeMatch = wwwProtocolRelativeMatch || tldProtocolRelativeMatch, prevChar = text3.charAt(offset - 1);
        if (!UrlMatchValidator.isValid(matchStr, schemeUrlMatch)) {
          return "continue";
        }
        if (offset > 0 && prevChar === "@") {
          return "continue";
        }
        if (offset > 0 && protocolRelativeMatch && this_1.wordCharRegExp.test(prevChar)) {
          return "continue";
        }
        if (/\?$/.test(matchStr)) {
          matchStr = matchStr.substr(0, matchStr.length - 1);
        }
        if (this_1.matchHasUnbalancedClosingParen(matchStr)) {
          matchStr = matchStr.substr(0, matchStr.length - 1);
        } else {
          var pos = this_1.matchHasInvalidCharAfterTld(matchStr, schemeUrlMatch);
          if (pos > -1) {
            matchStr = matchStr.substr(0, pos);
          }
        }
        var foundCommonScheme = ["http://", "https://"].find(function(commonScheme) {
          return !!schemeUrlMatch && schemeUrlMatch.indexOf(commonScheme) !== -1;
        });
        if (foundCommonScheme) {
          var indexOfSchemeStart = matchStr.indexOf(foundCommonScheme);
          matchStr = matchStr.substr(indexOfSchemeStart);
          schemeUrlMatch = schemeUrlMatch.substr(indexOfSchemeStart);
          offset = offset + indexOfSchemeStart;
        }
        var urlMatchType = schemeUrlMatch ? "scheme" : wwwUrlMatch ? "www" : "tld", protocolUrlMatch = !!schemeUrlMatch;
        matches.push(new UrlMatch({
          tagBuilder,
          matchedText: matchStr,
          offset,
          urlMatchType,
          url: matchStr,
          protocolUrlMatch,
          protocolRelativeMatch: !!protocolRelativeMatch,
          stripPrefix,
          stripTrailingSlash,
          decodePercentEncoding
        }));
      };
      var this_1 = this;
      while ((match = matcherRegex2.exec(text3)) !== null) {
        _loop_1();
      }
      return matches;
    };
    UrlMatcher2.prototype.matchHasUnbalancedClosingParen = function(matchStr) {
      var endChar = matchStr.charAt(matchStr.length - 1);
      var startChar;
      if (endChar === ")") {
        startChar = "(";
      } else if (endChar === "]") {
        startChar = "[";
      } else if (endChar === "}") {
        startChar = "{";
      } else {
        return false;
      }
      var numOpenBraces = 0;
      for (var i2 = 0, len = matchStr.length - 1; i2 < len; i2++) {
        var char = matchStr.charAt(i2);
        if (char === startChar) {
          numOpenBraces++;
        } else if (char === endChar) {
          numOpenBraces = Math.max(numOpenBraces - 1, 0);
        }
      }
      if (numOpenBraces === 0) {
        return true;
      }
      return false;
    };
    UrlMatcher2.prototype.matchHasInvalidCharAfterTld = function(urlMatch, schemeUrlMatch) {
      if (!urlMatch) {
        return -1;
      }
      var offset = 0;
      if (schemeUrlMatch) {
        offset = urlMatch.indexOf(":");
        urlMatch = urlMatch.slice(offset);
      }
      var re = new RegExp("^((.?//)?[-." + alphaNumericAndMarksCharsStr + "]*[-" + alphaNumericAndMarksCharsStr + "]\\.[-" + alphaNumericAndMarksCharsStr + "]+)");
      var res = re.exec(urlMatch);
      if (res === null) {
        return -1;
      }
      offset += res[1].length;
      urlMatch = urlMatch.slice(res[1].length);
      if (/^[^-.A-Za-z0-9:\/?#]/.test(urlMatch)) {
        return offset;
      }
      return -1;
    };
    return UrlMatcher2;
  })(Matcher)
);

// ../../node_modules/.pnpm/autolinker@3.16.2/node_modules/autolinker/dist/es2015/matcher/hashtag-matcher.js
var hashtagTextCharRe = new RegExp("[_".concat(alphaNumericAndMarksCharsStr, "]"));
var HashtagMatcher = (
  /** @class */
  (function(_super) {
    __extends(HashtagMatcher2, _super);
    function HashtagMatcher2(cfg) {
      var _this = _super.call(this, cfg) || this;
      _this.serviceName = "twitter";
      _this.serviceName = cfg.serviceName;
      return _this;
    }
    HashtagMatcher2.prototype.parseMatches = function(text3) {
      var tagBuilder = this.tagBuilder;
      var serviceName = this.serviceName;
      var matches = [];
      var len = text3.length;
      var charIdx = 0, hashCharIdx = -1, state = 0;
      while (charIdx < len) {
        var char = text3.charAt(charIdx);
        switch (state) {
          case 0:
            stateNone(char);
            break;
          case 1:
            stateNonHashtagWordChar(char);
            break;
          case 2:
            stateHashtagHashChar(char);
            break;
          case 3:
            stateHashtagTextChar(char);
            break;
          default:
            throwUnhandledCaseError(state);
        }
        charIdx++;
      }
      captureMatchIfValid();
      return matches;
      function stateNone(char2) {
        if (char2 === "#") {
          state = 2;
          hashCharIdx = charIdx;
        } else if (alphaNumericAndMarksCharRe.test(char2)) {
          state = 1;
        } else ;
      }
      function stateNonHashtagWordChar(char2) {
        if (alphaNumericAndMarksCharRe.test(char2)) ; else {
          state = 0;
        }
      }
      function stateHashtagHashChar(char2) {
        if (hashtagTextCharRe.test(char2)) {
          state = 3;
        } else if (alphaNumericAndMarksCharRe.test(char2)) {
          state = 1;
        } else {
          state = 0;
        }
      }
      function stateHashtagTextChar(char2) {
        if (hashtagTextCharRe.test(char2)) ; else {
          captureMatchIfValid();
          hashCharIdx = -1;
          if (alphaNumericAndMarksCharRe.test(char2)) {
            state = 1;
          } else {
            state = 0;
          }
        }
      }
      function captureMatchIfValid() {
        if (hashCharIdx > -1 && charIdx - hashCharIdx <= 140) {
          var matchedText = text3.slice(hashCharIdx, charIdx);
          var match = new HashtagMatch({
            tagBuilder,
            matchedText,
            offset: hashCharIdx,
            serviceName,
            hashtag: matchedText.slice(1)
          });
          matches.push(match);
        }
      }
    };
    return HashtagMatcher2;
  })(Matcher)
);
var hashtagServices = ["twitter", "facebook", "instagram", "tiktok"];

// ../../node_modules/.pnpm/autolinker@3.16.2/node_modules/autolinker/dist/es2015/matcher/phone-matcher.js
var mostPhoneNumbers = /(?:(?:(?:(\+)?\d{1,3}[-\040.]?)?\(?\d{3}\)?[-\040.]?\d{3}[-\040.]?\d{4})|(?:(\+)(?:9[976]\d|8[987530]\d|6[987]\d|5[90]\d|42\d|3[875]\d|2[98654321]\d|9[8543210]|8[6421]|6[6543210]|5[87654321]|4[987654310]|3[9643210]|2[70]|7|1)[-\040.]?(?:\d[-\040.]?){6,12}\d+))([,;]+[0-9]+#?)*/;
var japanesePhoneRe = /(0([1-9]{1}-?[1-9]\d{3}|[1-9]{2}-?\d{3}|[1-9]{2}\d{1}-?\d{2}|[1-9]{2}\d{2}-?\d{1})-?\d{4}|0[789]0-?\d{4}-?\d{4}|050-?\d{4}-?\d{4})/;
var phoneMatcherRegex = new RegExp("".concat(mostPhoneNumbers.source, "|").concat(japanesePhoneRe.source), "g");
var PhoneMatcher = (
  /** @class */
  (function(_super) {
    __extends(PhoneMatcher2, _super);
    function PhoneMatcher2() {
      var _this = _super !== null && _super.apply(this, arguments) || this;
      _this.matcherRegex = phoneMatcherRegex;
      return _this;
    }
    PhoneMatcher2.prototype.parseMatches = function(text3) {
      var matcherRegex2 = this.matcherRegex, tagBuilder = this.tagBuilder, matches = [], match;
      while ((match = matcherRegex2.exec(text3)) !== null) {
        var matchedText = match[0], cleanNumber = matchedText.replace(/[^0-9,;#]/g, ""), plusSign = !!(match[1] || match[2]), before = match.index == 0 ? "" : text3.substr(match.index - 1, 1), after = text3.substr(match.index + matchedText.length, 1), contextClear = !before.match(/\d/) && !after.match(/\d/);
        if (this.testMatch(match[3]) && this.testMatch(matchedText) && contextClear) {
          matches.push(new PhoneMatch({
            tagBuilder,
            matchedText,
            offset: match.index,
            number: cleanNumber,
            plusSign
          }));
        }
      }
      return matches;
    };
    PhoneMatcher2.prototype.testMatch = function(text3) {
      return nonDigitRe.test(text3);
    };
    return PhoneMatcher2;
  })(Matcher)
);

// ../../node_modules/.pnpm/autolinker@3.16.2/node_modules/autolinker/dist/es2015/matcher/mention-matcher.js
var twitterRegex = new RegExp("@[_".concat(alphaNumericAndMarksCharsStr, "]{1,50}(?![_").concat(alphaNumericAndMarksCharsStr, "])"), "g");
var instagramRegex = new RegExp("@[_.".concat(alphaNumericAndMarksCharsStr, "]{1,30}(?![_").concat(alphaNumericAndMarksCharsStr, "])"), "g");
var soundcloudRegex = new RegExp("@[-_.".concat(alphaNumericAndMarksCharsStr, "]{1,50}(?![-_").concat(alphaNumericAndMarksCharsStr, "])"), "g");
var tiktokRegex = new RegExp("@[_.".concat(alphaNumericAndMarksCharsStr, "]{1,23}[_").concat(alphaNumericAndMarksCharsStr, "](?![_").concat(alphaNumericAndMarksCharsStr, "])"), "g");
var nonWordCharRegex = new RegExp("[^" + alphaNumericAndMarksCharsStr + "]");
var MentionMatcher = (
  /** @class */
  (function(_super) {
    __extends(MentionMatcher2, _super);
    function MentionMatcher2(cfg) {
      var _this = _super.call(this, cfg) || this;
      _this.serviceName = "twitter";
      _this.matcherRegexes = {
        twitter: twitterRegex,
        instagram: instagramRegex,
        soundcloud: soundcloudRegex,
        tiktok: tiktokRegex
      };
      _this.nonWordCharRegex = nonWordCharRegex;
      _this.serviceName = cfg.serviceName;
      return _this;
    }
    MentionMatcher2.prototype.parseMatches = function(text3) {
      var serviceName = this.serviceName, matcherRegex2 = this.matcherRegexes[this.serviceName], nonWordCharRegex2 = this.nonWordCharRegex, tagBuilder = this.tagBuilder, matches = [], match;
      if (!matcherRegex2) {
        return matches;
      }
      while ((match = matcherRegex2.exec(text3)) !== null) {
        var offset = match.index, prevChar = text3.charAt(offset - 1);
        if (offset === 0 || nonWordCharRegex2.test(prevChar)) {
          var matchedText = match[0].replace(/\.+$/g, ""), mention = matchedText.slice(1);
          matches.push(new MentionMatch({
            tagBuilder,
            matchedText,
            offset,
            serviceName,
            mention
          }));
        }
      }
      return matches;
    };
    return MentionMatcher2;
  })(Matcher)
);

// ../../node_modules/.pnpm/autolinker@3.16.2/node_modules/autolinker/dist/es2015/htmlParser/parse-html.js
function parseHtml(html, _a) {
  var onOpenTag = _a.onOpenTag, onCloseTag = _a.onCloseTag, onText = _a.onText, onComment = _a.onComment, onDoctype = _a.onDoctype;
  var noCurrentTag = new CurrentTag();
  var charIdx = 0, len = html.length, state = 0, currentDataIdx = 0, currentTag = noCurrentTag;
  while (charIdx < len) {
    var char = html.charAt(charIdx);
    switch (state) {
      case 0:
        stateData(char);
        break;
      case 1:
        stateTagOpen(char);
        break;
      case 2:
        stateEndTagOpen(char);
        break;
      case 3:
        stateTagName(char);
        break;
      case 4:
        stateBeforeAttributeName(char);
        break;
      case 5:
        stateAttributeName(char);
        break;
      case 6:
        stateAfterAttributeName(char);
        break;
      case 7:
        stateBeforeAttributeValue(char);
        break;
      case 8:
        stateAttributeValueDoubleQuoted(char);
        break;
      case 9:
        stateAttributeValueSingleQuoted(char);
        break;
      case 10:
        stateAttributeValueUnquoted(char);
        break;
      case 11:
        stateAfterAttributeValueQuoted(char);
        break;
      case 12:
        stateSelfClosingStartTag(char);
        break;
      case 13:
        stateMarkupDeclarationOpen();
        break;
      case 14:
        stateCommentStart(char);
        break;
      case 15:
        stateCommentStartDash(char);
        break;
      case 16:
        stateComment(char);
        break;
      case 17:
        stateCommentEndDash(char);
        break;
      case 18:
        stateCommentEnd(char);
        break;
      case 19:
        stateCommentEndBang(char);
        break;
      case 20:
        stateDoctype(char);
        break;
      default:
        throwUnhandledCaseError(state);
    }
    charIdx++;
  }
  if (currentDataIdx < charIdx) {
    emitText();
  }
  function stateData(char2) {
    if (char2 === "<") {
      startNewTag();
    }
  }
  function stateTagOpen(char2) {
    if (char2 === "!") {
      state = 13;
    } else if (char2 === "/") {
      state = 2;
      currentTag = new CurrentTag(__assign(__assign({}, currentTag), { isClosing: true }));
    } else if (char2 === "<") {
      startNewTag();
    } else if (letterRe.test(char2)) {
      state = 3;
      currentTag = new CurrentTag(__assign(__assign({}, currentTag), { isOpening: true }));
    } else {
      state = 0;
      currentTag = noCurrentTag;
    }
  }
  function stateTagName(char2) {
    if (whitespaceRe.test(char2)) {
      currentTag = new CurrentTag(__assign(__assign({}, currentTag), { name: captureTagName() }));
      state = 4;
    } else if (char2 === "<") {
      startNewTag();
    } else if (char2 === "/") {
      currentTag = new CurrentTag(__assign(__assign({}, currentTag), { name: captureTagName() }));
      state = 12;
    } else if (char2 === ">") {
      currentTag = new CurrentTag(__assign(__assign({}, currentTag), { name: captureTagName() }));
      emitTagAndPreviousTextNode();
    } else if (!letterRe.test(char2) && !digitRe.test(char2) && char2 !== ":") {
      resetToDataState();
    } else ;
  }
  function stateEndTagOpen(char2) {
    if (char2 === ">") {
      resetToDataState();
    } else if (letterRe.test(char2)) {
      state = 3;
    } else {
      resetToDataState();
    }
  }
  function stateBeforeAttributeName(char2) {
    if (whitespaceRe.test(char2)) ; else if (char2 === "/") {
      state = 12;
    } else if (char2 === ">") {
      emitTagAndPreviousTextNode();
    } else if (char2 === "<") {
      startNewTag();
    } else if (char2 === "=" || quoteRe.test(char2) || controlCharsRe.test(char2)) {
      resetToDataState();
    } else {
      state = 5;
    }
  }
  function stateAttributeName(char2) {
    if (whitespaceRe.test(char2)) {
      state = 6;
    } else if (char2 === "/") {
      state = 12;
    } else if (char2 === "=") {
      state = 7;
    } else if (char2 === ">") {
      emitTagAndPreviousTextNode();
    } else if (char2 === "<") {
      startNewTag();
    } else if (quoteRe.test(char2)) {
      resetToDataState();
    } else ;
  }
  function stateAfterAttributeName(char2) {
    if (whitespaceRe.test(char2)) ; else if (char2 === "/") {
      state = 12;
    } else if (char2 === "=") {
      state = 7;
    } else if (char2 === ">") {
      emitTagAndPreviousTextNode();
    } else if (char2 === "<") {
      startNewTag();
    } else if (quoteRe.test(char2)) {
      resetToDataState();
    } else {
      state = 5;
    }
  }
  function stateBeforeAttributeValue(char2) {
    if (whitespaceRe.test(char2)) ; else if (char2 === '"') {
      state = 8;
    } else if (char2 === "'") {
      state = 9;
    } else if (/[>=`]/.test(char2)) {
      resetToDataState();
    } else if (char2 === "<") {
      startNewTag();
    } else {
      state = 10;
    }
  }
  function stateAttributeValueDoubleQuoted(char2) {
    if (char2 === '"') {
      state = 11;
    }
  }
  function stateAttributeValueSingleQuoted(char2) {
    if (char2 === "'") {
      state = 11;
    }
  }
  function stateAttributeValueUnquoted(char2) {
    if (whitespaceRe.test(char2)) {
      state = 4;
    } else if (char2 === ">") {
      emitTagAndPreviousTextNode();
    } else if (char2 === "<") {
      startNewTag();
    } else ;
  }
  function stateAfterAttributeValueQuoted(char2) {
    if (whitespaceRe.test(char2)) {
      state = 4;
    } else if (char2 === "/") {
      state = 12;
    } else if (char2 === ">") {
      emitTagAndPreviousTextNode();
    } else if (char2 === "<") {
      startNewTag();
    } else {
      state = 4;
      reconsumeCurrentCharacter();
    }
  }
  function stateSelfClosingStartTag(char2) {
    if (char2 === ">") {
      currentTag = new CurrentTag(__assign(__assign({}, currentTag), { isClosing: true }));
      emitTagAndPreviousTextNode();
    } else {
      state = 4;
    }
  }
  function stateMarkupDeclarationOpen(char2) {
    if (html.substr(charIdx, 2) === "--") {
      charIdx += 2;
      currentTag = new CurrentTag(__assign(__assign({}, currentTag), { type: "comment" }));
      state = 14;
    } else if (html.substr(charIdx, 7).toUpperCase() === "DOCTYPE") {
      charIdx += 7;
      currentTag = new CurrentTag(__assign(__assign({}, currentTag), { type: "doctype" }));
      state = 20;
    } else {
      resetToDataState();
    }
  }
  function stateCommentStart(char2) {
    if (char2 === "-") {
      state = 15;
    } else if (char2 === ">") {
      resetToDataState();
    } else {
      state = 16;
    }
  }
  function stateCommentStartDash(char2) {
    if (char2 === "-") {
      state = 18;
    } else if (char2 === ">") {
      resetToDataState();
    } else {
      state = 16;
    }
  }
  function stateComment(char2) {
    if (char2 === "-") {
      state = 17;
    }
  }
  function stateCommentEndDash(char2) {
    if (char2 === "-") {
      state = 18;
    } else {
      state = 16;
    }
  }
  function stateCommentEnd(char2) {
    if (char2 === ">") {
      emitTagAndPreviousTextNode();
    } else if (char2 === "!") {
      state = 19;
    } else if (char2 === "-") ; else {
      state = 16;
    }
  }
  function stateCommentEndBang(char2) {
    if (char2 === "-") {
      state = 17;
    } else if (char2 === ">") {
      emitTagAndPreviousTextNode();
    } else {
      state = 16;
    }
  }
  function stateDoctype(char2) {
    if (char2 === ">") {
      emitTagAndPreviousTextNode();
    } else if (char2 === "<") {
      startNewTag();
    } else ;
  }
  function resetToDataState() {
    state = 0;
    currentTag = noCurrentTag;
  }
  function startNewTag() {
    state = 1;
    currentTag = new CurrentTag({ idx: charIdx });
  }
  function emitTagAndPreviousTextNode() {
    var textBeforeTag = html.slice(currentDataIdx, currentTag.idx);
    if (textBeforeTag) {
      onText(textBeforeTag, currentDataIdx);
    }
    if (currentTag.type === "comment") {
      onComment(currentTag.idx);
    } else if (currentTag.type === "doctype") {
      onDoctype(currentTag.idx);
    } else {
      if (currentTag.isOpening) {
        onOpenTag(currentTag.name, currentTag.idx);
      }
      if (currentTag.isClosing) {
        onCloseTag(currentTag.name, currentTag.idx);
      }
    }
    resetToDataState();
    currentDataIdx = charIdx + 1;
  }
  function emitText() {
    var text3 = html.slice(currentDataIdx, charIdx);
    onText(text3, currentDataIdx);
    currentDataIdx = charIdx + 1;
  }
  function captureTagName() {
    var startIdx = currentTag.idx + (currentTag.isClosing ? 2 : 1);
    return html.slice(startIdx, charIdx).toLowerCase();
  }
  function reconsumeCurrentCharacter() {
    charIdx--;
  }
}
var CurrentTag = (
  /** @class */
  /* @__PURE__ */ (function() {
    function CurrentTag2(cfg) {
      if (cfg === void 0) {
        cfg = {};
      }
      this.idx = cfg.idx !== void 0 ? cfg.idx : -1;
      this.type = cfg.type || "tag";
      this.name = cfg.name || "";
      this.isOpening = !!cfg.isOpening;
      this.isClosing = !!cfg.isClosing;
    }
    return CurrentTag2;
  })()
);

// ../../node_modules/.pnpm/autolinker@3.16.2/node_modules/autolinker/dist/es2015/autolinker.js
var Autolinker = (
  /** @class */
  (function() {
    function Autolinker2(cfg) {
      if (cfg === void 0) {
        cfg = {};
      }
      this.version = Autolinker2.version;
      this.urls = {};
      this.email = true;
      this.phone = true;
      this.hashtag = false;
      this.mention = false;
      this.newWindow = true;
      this.stripPrefix = {
        scheme: true,
        www: true
      };
      this.stripTrailingSlash = true;
      this.decodePercentEncoding = true;
      this.truncate = {
        length: 0,
        location: "end"
      };
      this.className = "";
      this.replaceFn = null;
      this.context = void 0;
      this.sanitizeHtml = false;
      this.matchers = null;
      this.tagBuilder = null;
      this.urls = this.normalizeUrlsCfg(cfg.urls);
      this.email = typeof cfg.email === "boolean" ? cfg.email : this.email;
      this.phone = typeof cfg.phone === "boolean" ? cfg.phone : this.phone;
      this.hashtag = cfg.hashtag || this.hashtag;
      this.mention = cfg.mention || this.mention;
      this.newWindow = typeof cfg.newWindow === "boolean" ? cfg.newWindow : this.newWindow;
      this.stripPrefix = this.normalizeStripPrefixCfg(cfg.stripPrefix);
      this.stripTrailingSlash = typeof cfg.stripTrailingSlash === "boolean" ? cfg.stripTrailingSlash : this.stripTrailingSlash;
      this.decodePercentEncoding = typeof cfg.decodePercentEncoding === "boolean" ? cfg.decodePercentEncoding : this.decodePercentEncoding;
      this.sanitizeHtml = cfg.sanitizeHtml || false;
      var mention = this.mention;
      if (mention !== false && ["twitter", "instagram", "soundcloud", "tiktok"].indexOf(mention) === -1) {
        throw new Error("invalid `mention` cfg '".concat(mention, "' - see docs"));
      }
      var hashtag = this.hashtag;
      if (hashtag !== false && hashtagServices.indexOf(hashtag) === -1) {
        throw new Error("invalid `hashtag` cfg '".concat(hashtag, "' - see docs"));
      }
      this.truncate = this.normalizeTruncateCfg(cfg.truncate);
      this.className = cfg.className || this.className;
      this.replaceFn = cfg.replaceFn || this.replaceFn;
      this.context = cfg.context || this;
    }
    Autolinker2.link = function(textOrHtml, options) {
      var autolinker = new Autolinker2(options);
      return autolinker.link(textOrHtml);
    };
    Autolinker2.parse = function(textOrHtml, options) {
      var autolinker = new Autolinker2(options);
      return autolinker.parse(textOrHtml);
    };
    Autolinker2.prototype.normalizeUrlsCfg = function(urls) {
      if (urls == null)
        urls = true;
      if (typeof urls === "boolean") {
        return { schemeMatches: urls, wwwMatches: urls, tldMatches: urls };
      } else {
        return {
          schemeMatches: typeof urls.schemeMatches === "boolean" ? urls.schemeMatches : true,
          wwwMatches: typeof urls.wwwMatches === "boolean" ? urls.wwwMatches : true,
          tldMatches: typeof urls.tldMatches === "boolean" ? urls.tldMatches : true
        };
      }
    };
    Autolinker2.prototype.normalizeStripPrefixCfg = function(stripPrefix) {
      if (stripPrefix == null)
        stripPrefix = true;
      if (typeof stripPrefix === "boolean") {
        return { scheme: stripPrefix, www: stripPrefix };
      } else {
        return {
          scheme: typeof stripPrefix.scheme === "boolean" ? stripPrefix.scheme : true,
          www: typeof stripPrefix.www === "boolean" ? stripPrefix.www : true
        };
      }
    };
    Autolinker2.prototype.normalizeTruncateCfg = function(truncate) {
      if (typeof truncate === "number") {
        return { length: truncate, location: "end" };
      } else {
        return defaults(truncate || {}, {
          length: Number.POSITIVE_INFINITY,
          location: "end"
        });
      }
    };
    Autolinker2.prototype.parse = function(textOrHtml) {
      var _this = this;
      var skipTagNames = ["a", "style", "script"], skipTagsStackCount = 0, matches = [];
      parseHtml(textOrHtml, {
        onOpenTag: function(tagName) {
          if (skipTagNames.indexOf(tagName) >= 0) {
            skipTagsStackCount++;
          }
        },
        onText: function(text3, offset) {
          if (skipTagsStackCount === 0) {
            var htmlCharacterEntitiesRegex = /(&nbsp;|&#160;|&lt;|&#60;|&gt;|&#62;|&quot;|&#34;|&#39;)/gi;
            var textSplit = splitAndCapture(text3, htmlCharacterEntitiesRegex);
            var currentOffset_1 = offset;
            textSplit.forEach(function(splitText, i2) {
              if (i2 % 2 === 0) {
                var textNodeMatches = _this.parseText(splitText, currentOffset_1);
                matches.push.apply(matches, textNodeMatches);
              }
              currentOffset_1 += splitText.length;
            });
          }
        },
        onCloseTag: function(tagName) {
          if (skipTagNames.indexOf(tagName) >= 0) {
            skipTagsStackCount = Math.max(skipTagsStackCount - 1, 0);
          }
        },
        onComment: function(offset) {
        },
        onDoctype: function(offset) {
        }
        // no need to process doctype nodes
      });
      matches = this.compactMatches(matches);
      matches = this.removeUnwantedMatches(matches);
      return matches;
    };
    Autolinker2.prototype.compactMatches = function(matches) {
      matches.sort(function(a2, b) {
        return a2.getOffset() - b.getOffset();
      });
      var i2 = 0;
      while (i2 < matches.length - 1) {
        var match = matches[i2], offset = match.getOffset(), matchedTextLength = match.getMatchedText().length, endIdx = offset + matchedTextLength;
        if (i2 + 1 < matches.length) {
          if (matches[i2 + 1].getOffset() === offset) {
            var removeIdx = matches[i2 + 1].getMatchedText().length > matchedTextLength ? i2 : i2 + 1;
            matches.splice(removeIdx, 1);
            continue;
          }
          if (matches[i2 + 1].getOffset() < endIdx) {
            matches.splice(i2 + 1, 1);
            continue;
          }
        }
        i2++;
      }
      return matches;
    };
    Autolinker2.prototype.removeUnwantedMatches = function(matches) {
      if (!this.hashtag)
        remove(matches, function(match) {
          return match.getType() === "hashtag";
        });
      if (!this.email)
        remove(matches, function(match) {
          return match.getType() === "email";
        });
      if (!this.phone)
        remove(matches, function(match) {
          return match.getType() === "phone";
        });
      if (!this.mention)
        remove(matches, function(match) {
          return match.getType() === "mention";
        });
      if (!this.urls.schemeMatches) {
        remove(matches, function(m) {
          return m.getType() === "url" && m.getUrlMatchType() === "scheme";
        });
      }
      if (!this.urls.wwwMatches) {
        remove(matches, function(m) {
          return m.getType() === "url" && m.getUrlMatchType() === "www";
        });
      }
      if (!this.urls.tldMatches) {
        remove(matches, function(m) {
          return m.getType() === "url" && m.getUrlMatchType() === "tld";
        });
      }
      return matches;
    };
    Autolinker2.prototype.parseText = function(text3, offset) {
      if (offset === void 0) {
        offset = 0;
      }
      offset = offset || 0;
      var matchers = this.getMatchers(), matches = [];
      for (var i2 = 0, numMatchers = matchers.length; i2 < numMatchers; i2++) {
        var textMatches = matchers[i2].parseMatches(text3);
        for (var j = 0, numTextMatches = textMatches.length; j < numTextMatches; j++) {
          textMatches[j].setOffset(offset + textMatches[j].getOffset());
        }
        matches.push.apply(matches, textMatches);
      }
      return matches;
    };
    Autolinker2.prototype.link = function(textOrHtml) {
      if (!textOrHtml) {
        return "";
      }
      if (this.sanitizeHtml) {
        textOrHtml = textOrHtml.replace(/</g, "&lt;").replace(/>/g, "&gt;");
      }
      var matches = this.parse(textOrHtml), newHtml = [], lastIndex = 0;
      for (var i2 = 0, len = matches.length; i2 < len; i2++) {
        var match = matches[i2];
        newHtml.push(textOrHtml.substring(lastIndex, match.getOffset()));
        newHtml.push(this.createMatchReturnVal(match));
        lastIndex = match.getOffset() + match.getMatchedText().length;
      }
      newHtml.push(textOrHtml.substring(lastIndex));
      return newHtml.join("");
    };
    Autolinker2.prototype.createMatchReturnVal = function(match) {
      var replaceFnResult;
      if (this.replaceFn) {
        replaceFnResult = this.replaceFn.call(this.context, match);
      }
      if (typeof replaceFnResult === "string") {
        return replaceFnResult;
      } else if (replaceFnResult === false) {
        return match.getMatchedText();
      } else if (replaceFnResult instanceof HtmlTag) {
        return replaceFnResult.toAnchorString();
      } else {
        var anchorTag = match.buildTag();
        return anchorTag.toAnchorString();
      }
    };
    Autolinker2.prototype.getMatchers = function() {
      if (!this.matchers) {
        var tagBuilder = this.getTagBuilder();
        var matchers = [
          new HashtagMatcher({
            tagBuilder,
            serviceName: this.hashtag
          }),
          new EmailMatcher({ tagBuilder }),
          new PhoneMatcher({ tagBuilder }),
          new MentionMatcher({
            tagBuilder,
            serviceName: this.mention
          }),
          new UrlMatcher({
            tagBuilder,
            stripPrefix: this.stripPrefix,
            stripTrailingSlash: this.stripTrailingSlash,
            decodePercentEncoding: this.decodePercentEncoding
          })
        ];
        return this.matchers = matchers;
      } else {
        return this.matchers;
      }
    };
    Autolinker2.prototype.getTagBuilder = function() {
      var tagBuilder = this.tagBuilder;
      if (!tagBuilder) {
        tagBuilder = this.tagBuilder = new AnchorTagBuilder({
          newWindow: this.newWindow,
          truncate: this.truncate,
          className: this.className
        });
      }
      return tagBuilder;
    };
    Autolinker2.version = version;
    Autolinker2.AnchorTagBuilder = AnchorTagBuilder;
    Autolinker2.HtmlTag = HtmlTag;
    Autolinker2.matcher = {
      Email: EmailMatcher,
      Hashtag: HashtagMatcher,
      Matcher,
      Mention: MentionMatcher,
      Phone: PhoneMatcher,
      Url: UrlMatcher
    };
    Autolinker2.match = {
      Email: EmailMatch,
      Hashtag: HashtagMatch,
      Match,
      Mention: MentionMatch,
      Phone: PhoneMatch,
      Url: UrlMatch
    };
    return Autolinker2;
  })()
);
var autolinker_default = Autolinker;

// ../../node_modules/.pnpm/autolinker@3.16.2/node_modules/autolinker/dist/es2015/index.js
var es2015_default = autolinker_default;

// ../../node_modules/.pnpm/remarkable@2.0.1/node_modules/remarkable/dist/esm/linkify.js
var LINK_SCAN_RE = /www|@|\:\/\//;
function isLinkOpen(str) {
  return /^<a[>\s]/i.test(str);
}
function isLinkClose(str) {
  return /^<\/a\s*>/i.test(str);
}
function createLinkifier() {
  var links2 = [];
  var autolinker = new es2015_default({
    stripPrefix: false,
    url: true,
    email: true,
    replaceFn: function(match) {
      switch (match.getType()) {
        /*eslint default-case:0*/
        case "url":
          links2.push({
            text: match.matchedText,
            url: match.getUrl()
          });
          break;
        case "email":
          links2.push({
            text: match.matchedText,
            // normalize email protocol
            url: "mailto:" + match.getEmail().replace(/^mailto:/i, "")
          });
          break;
      }
      return false;
    }
  });
  return {
    links: links2,
    autolinker
  };
}
function parseTokens(state) {
  var i2, j, l, tokens, token, text3, nodes, ln, pos, level, htmlLinkLevel, blockTokens = state.tokens, linkifier = null, links2, autolinker;
  for (j = 0, l = blockTokens.length; j < l; j++) {
    if (blockTokens[j].type !== "inline") {
      continue;
    }
    tokens = blockTokens[j].children;
    htmlLinkLevel = 0;
    for (i2 = tokens.length - 1; i2 >= 0; i2--) {
      token = tokens[i2];
      if (token.type === "link_close") {
        i2--;
        while (tokens[i2].level !== token.level && tokens[i2].type !== "link_open") {
          i2--;
        }
        continue;
      }
      if (token.type === "htmltag") {
        if (isLinkOpen(token.content) && htmlLinkLevel > 0) {
          htmlLinkLevel--;
        }
        if (isLinkClose(token.content)) {
          htmlLinkLevel++;
        }
      }
      if (htmlLinkLevel > 0) {
        continue;
      }
      if (token.type === "text" && LINK_SCAN_RE.test(token.content)) {
        if (!linkifier) {
          linkifier = createLinkifier();
          links2 = linkifier.links;
          autolinker = linkifier.autolinker;
        }
        text3 = token.content;
        links2.length = 0;
        autolinker.link(text3);
        if (!links2.length) {
          continue;
        }
        nodes = [];
        level = token.level;
        for (ln = 0; ln < links2.length; ln++) {
          if (!state.inline.validateLink(links2[ln].url)) {
            continue;
          }
          pos = text3.indexOf(links2[ln].text);
          if (pos) {
            nodes.push({
              type: "text",
              content: text3.slice(0, pos),
              level
            });
          }
          nodes.push({
            type: "link_open",
            href: links2[ln].url,
            title: "",
            level: level++
          });
          nodes.push({
            type: "text",
            content: links2[ln].text,
            level
          });
          nodes.push({
            type: "link_close",
            level: --level
          });
          text3 = text3.slice(pos + links2[ln].text.length);
        }
        if (text3.length) {
          nodes.push({
            type: "text",
            content: text3,
            level
          });
        }
        blockTokens[j].children = tokens = [].concat(tokens.slice(0, i2), nodes, tokens.slice(i2 + 1));
      }
    }
  }
}
function linkify2(md) {
  md.core.ruler.push("linkify", parseTokens);
}

// src/methods/linear-linkify.ts
var LINK_SCAN_RE2 = /www|@|:\/\//;
var isLinkOpen2 = (str) => /^<a[>\s]/i.test(str);
var isLinkClose2 = (str) => /^<\/a\s*>/i.test(str);
function linearLinkify(md) {
  const ruler = md.core.ruler;
  const rule = ruler.__rules__.find((r) => r.name === "linkify");
  if (!rule) return;
  const original = rule.fn;
  ruler.at("linkify", (state) => {
    const picked = [];
    for (const block2 of state.tokens) {
      if (block2.type !== "inline" || !block2.children) continue;
      const tokens = block2.children;
      let htmlLinkLevel = 0;
      for (let i2 = tokens.length - 1; i2 >= 0; i2--) {
        const token = tokens[i2];
        if (token.type === "link_close") {
          i2--;
          while (tokens[i2].level !== token.level && tokens[i2].type !== "link_open") i2--;
          continue;
        }
        if (token.type === "htmltag") {
          if (isLinkOpen2(token.content ?? "") && htmlLinkLevel > 0) htmlLinkLevel--;
          if (isLinkClose2(token.content ?? "")) htmlLinkLevel++;
        }
        if (htmlLinkLevel > 0) continue;
        if (token.type === "text" && LINK_SCAN_RE2.test(token.content ?? "")) {
          picked.push({ block: block2, at: i2, single: { type: "inline", children: [token] } });
        }
      }
    }
    if (picked.length === 0) return;
    original({ ...state, tokens: picked.map((p2) => p2.single) });
    const byBlock = /* @__PURE__ */ new Map();
    for (const p2 of picked) {
      const nodes = p2.single.children ?? [];
      if (nodes.length === 1 && nodes[0] === p2.block.children[p2.at]) continue;
      let replacements = byBlock.get(p2.block);
      if (!replacements) byBlock.set(p2.block, replacements = /* @__PURE__ */ new Map());
      replacements.set(p2.at, nodes);
    }
    for (const [block2, replacements] of byBlock) {
      const rebuilt = [];
      const children = block2.children;
      for (let i2 = 0; i2 < children.length; i2++) {
        const nodes = replacements.get(i2);
        if (nodes) {
          for (const node of nodes) rebuilt.push(node);
        } else {
          rebuilt.push(children[i2]);
        }
      }
      block2.children = rebuilt;
    }
  });
}

// src/methods/bounded-marks.ts
var READS_ON = {
  emphasis: "*_",
  del: "~",
  mark: "=",
  ins: "+",
  footnote_inline: "^",
  links: "[!",
  footnote_ref: "[",
  backticks: "`",
  htmltag: "<"
};
var MAX_WASTED_STEPS = 2e6;
var CHARS_PER_STEP = 16;
var STEPS_PER_COPIED_CHAR = 8;
var STEPS_PER_COPIED_PICTURE = 1e3;
var MAX_INLINE_NOTES = 1e3;
var MAX_NOTE_USES = 2e3;
var MAX_NESTING = 20;
function charsReadFrom(name, { src, isInLabel }, pos, labelEnd) {
  const rest = src.length - pos;
  if (name === "footnote_ref") return src[pos + 1] === "^" ? rest : 0;
  if (name === "links") {
    if (isInLabel || src[src[pos] === "!" ? pos + 1 : pos] !== "[") return 0;
    if (src.startsWith("](<", labelEnd)) return rest * 4;
    return src.startsWith("](", labelEnd) ? rest : labelEnd - pos;
  }
  if (name !== "htmltag") return 0;
  if (src[pos + 1] === "!" || src[pos + 1] === "?") return rest;
  if (!/[a-z]/i.test(src[pos + 1] ?? "")) return 0;
  const stop = /[<>"']/g;
  stop.lastIndex = pos + 1;
  const end = stop.exec(src);
  return !end || end[0] === '"' || end[0] === "'" ? rest : end.index - pos;
}
function boundedMarks(md, maxWastedSteps = MAX_WASTED_STEPS) {
  const { core, inline: inline2 } = md;
  const wasted = /* @__PURE__ */ new WeakMap();
  const notes = /* @__PURE__ */ new WeakMap();
  const uses = /* @__PURE__ */ new WeakMap();
  let steps = 0;
  let lastEnd = 0;
  const isSpent = (env) => (wasted.get(env) ?? 0) > maxWastedSteps;
  const waste = (env, cost) => void wasted.set(env, (wasted.get(env) ?? 0) + cost);
  const skipToken = inline2.skipToken;
  inline2.skipToken = function(state) {
    steps++;
    skipToken.call(this, state);
    lastEnd = state.pos;
  };
  for (const { name, fn } of [...inline2.ruler.__rules__]) {
    const starts = READS_ON[name];
    if (!starts) continue;
    inline2.ruler.at(name, (state, silent) => {
      const { env, src, pos, tokens } = state;
      if (!starts.includes(src[pos]) || isSpent(env) || state.linkLevel >= MAX_NESTING) return false;
      const isNote = name === "footnote_inline";
      const noted = isNote ? notes.get(env) ?? 0 : 0;
      if (noted >= MAX_INLINE_NOTES) return false;
      if (name === "footnote_ref" && (uses.get(env) ?? 0) >= MAX_NOTE_USES) return false;
      const before = steps;
      const count = tokens.length;
      lastEnd = src[pos] === "!" ? pos + 2 : pos + 1;
      const found = fn(state, silent);
      if (name === "backticks") {
        let end = pos;
        while (src[end] === "`") end++;
        if (state.pos === end) waste(env, (src.length - end) / CHARS_PER_STEP);
      } else if (!found) {
        waste(env, steps - before + charsReadFrom(name, state, pos, lastEnd) / CHARS_PER_STEP);
      } else if (!silent) {
        if (isNote) notes.set(env, noted + 1);
        if (name === "footnote_ref") uses.set(env, (uses.get(env) ?? 0) + 1);
        const link = tokens[count]?.type === "text" ? tokens[count + 1] : tokens[count];
        const length = (link?.href ?? link?.src ?? "").length + (link?.title ?? "").length;
        const copied = name === "links" ? length - (state.pos - pos) : 0;
        if (copied > 0) waste(env, copied * STEPS_PER_COPIED_CHAR + (link.src ? STEPS_PER_COPIED_PICTURE : 0));
      }
      return found;
    });
  }
  const { fn: abbreviations } = core.ruler.__rules__.find(({ name }) => name === "abbr2");
  core.ruler.at("abbr2", ({ env, tokens }) => {
    if (!env.abbreviations) return;
    for (const block2 of tokens) {
      if (!block2.children) continue;
      const children = [];
      for (const token of block2.children) {
        const single = { type: "inline", children: [token] };
        if (!isSpent(env)) abbreviations({ env, tokens: [single] });
        let isOpen = false;
        for (const part of single.children) {
          if (part.type === "abbr_open") {
            isOpen = !isSpent(env);
            if (isOpen) waste(env, part.title.length * STEPS_PER_COPIED_CHAR);
          }
          if (isOpen || !part.type.startsWith("abbr_")) children.push(part);
        }
      }
      block2.children = children;
    }
  });
}

// src/methods/definition-lists.ts
function definitionLists(md) {
  const { ruler } = md.block;
  const { fn: rule, alt } = ruler.__rules__.find(({ name }) => name === "deflist");
  ruler.at("deflist", (state, startLine, endLine, silent) => {
    const definition = startLine + (state.isEmpty(startLine + 1) ? 2 : 1);
    if (!silent && definition >= endLine) return false;
    return rule(state, startLine, endLine, silent);
  }, { alt });
  ruler.enable(["deflist"]);
}

// src/methods/quotes.ts
var MAX_LINES_AHEAD = 5e5;
var NO_START = -1e9;
function quotes(md, maxLinesAhead = MAX_LINES_AHEAD) {
  const parser = md.block;
  const unused = /* @__PURE__ */ new WeakMap();
  const spent = (state) => state.env ? unused.get(state.env) ?? 0 : 0;
  const tokenize = parser.tokenize;
  parser.tokenize = function(state, startLine, endLine) {
    const quote = state.parentType === "blockquote";
    if (quote) {
      for (let line = startLine; line < endLine; line++) {
        if (state.tShift[line] < 0) state.tShift[line] = NO_START;
      }
    }
    tokenize.call(this, state, startLine, endLine);
    if (quote && state.env && state.line < endLine) unused.set(state.env, spent(state) + endLine - state.line);
  };
  const { fn: rule, alt } = parser.ruler.__rules__.find(({ name }) => name === "blockquote");
  parser.ruler.at("blockquote", (state, startLine, endLine, silent) => rule(state, startLine, spent(state) > maxLinesAhead ? startLine + 1 : endLine, silent), { alt });
}
var domSerializer = domSerializerModule__namespace.default || domSerializerModule__namespace;
var URL_RUN = /https?:\/\/(?:[^\s<>"'`()]|\([^\s<>"'`()]*\)|\()+/gi;
var AMP_PAIR = "\uE000\uE001";
var AMP_PAIR_G = /\uE000\uE001/g;
var AMP_PAIR_HREF = /\uE000\uE001|%EE%80%80%EE%80%81/g;
var ampEscapes = false;
function pairedSource(src) {
  const paired = src.replace(
    BACKSLASH_RUN,
    (run) => run.endsWith("&") && run.length % 2 === 0 ? run.slice(0, -2) + AMP_PAIR : run
  );
  return paired.includes(AMP_PAIR) ? paired : null;
}
var BACKSLASH_RUN = /\\+&?/g;
function wrapRule(ruler, name, wrap) {
  const rule = ruler.__rules__.find((r) => r.name === name);
  if (rule) ruler.at(name, wrap(rule.fn));
}
function withPairedSource(rule) {
  return (state, silent) => {
    if (!ampEscapes || state.ampInside) return rule(state, silent);
    if (state.ampPaired === void 0) state.ampPaired = pairedSource(state.src);
    const paired = state.ampPaired;
    if (paired === null) return rule(state, silent);
    const src = state.src;
    state.src = paired;
    state.ampInside = true;
    state.ampOriginal = src;
    try {
      return rule(state, silent);
    } finally {
      state.src = src;
      state.ampInside = false;
      state.ampOriginal = void 0;
    }
  };
}
function withOriginalSource(rule) {
  return (state, silent) => {
    if (!state.ampInside || state.ampOriginal === void 0) return rule(state, silent);
    const paired = state.src;
    state.src = state.ampOriginal;
    try {
      return rule(state, silent);
    } finally {
      state.src = paired;
    }
  };
}
function withPairedReferences(rule) {
  return (state) => {
    if (!ampEscapes) return rule(state);
    const originals = /* @__PURE__ */ new Map();
    for (const token of state.tokens) {
      if (token.type !== "inline" || !token.content) continue;
      const paired = pairedSource(token.content);
      if (paired === null) continue;
      originals.set(token, { original: token.content, paired });
      token.content = paired;
    }
    try {
      return rule(state);
    } finally {
      for (const [token, { original, paired }] of originals) {
        token.content = token.content === paired ? original : token.content?.replace(AMP_PAIR_G, "\\&");
      }
    }
  };
}
var MAX_HIGHLIGHT_LENGTH = 2e4;
var escapeCode = (text3) => text3.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
var hrefAmp = (value) => value.replace(AMP_PAIR_HREF, "&");
var literalAmp = (value) => value.replace(AMP_PAIR_G, "&");
var sourceAmp = (value) => value.replace(AMP_PAIR_G, "\\&");
function restorePairedAmpersands(token) {
  if (token.content === void 0 || !token.content.includes(AMP_PAIR)) return;
  token.content = token.type === "code" || token.type === "htmltag" ? sourceAmp(token.content) : literalAmp(token.content);
}
function decodeDestinations(state) {
  for (const block2 of state.tokens) {
    if (block2.type !== "inline" || !block2.children) continue;
    for (const token of block2.children) {
      if (token.type === "image" && token.src) token.src = decodeCompleteReferences(token.src);
      else if (token.type === "link_open" && token.href) token.href = decodeCompleteReferences(token.href);
      if (!ampEscapes) continue;
      if (token.src) token.src = hrefAmp(token.src);
      if (token.href) token.href = hrefAmp(token.href);
      if (token.alt) token.alt = literalAmp(token.alt);
      if (token.title) token.title = literalAmp(token.title);
      restorePairedAmpersands(token);
    }
  }
  return true;
}
function undecodedAngleDestination(value, raw, unswap) {
  try {
    if (value !== uriNormalized(utils.replaceEntities(utils.unescapeMd(raw)))) return void 0;
    return plainDestination(utils.unescapeMd(unswap(raw)));
  } catch {
    return void 0;
  }
}
function angleDestination(src, pos, max) {
  if (src.charCodeAt(pos) !== 60) return null;
  for (let at = pos + 1; at < max; at++) {
    const code2 = src.charCodeAt(at);
    if (code2 === 10) return null;
    if (code2 === 62) return src.slice(pos + 1, at);
    if (code2 === 92 && at + 1 < max) at++;
  }
  return null;
}
var skipSpaces2 = (src, pos, max) => {
  while (pos < max && (src.charCodeAt(pos) === 32 || src.charCodeAt(pos) === 10)) pos++;
  return pos;
};
function linkLabelEnd(state, start) {
  const oldPos = state.pos;
  const oldFlag = state.isInLabel;
  state.pos = start + 1;
  state.isInLabel = true;
  let level = 1;
  let end = -1;
  while (state.pos < state.posMax) {
    const code2 = state.src.charCodeAt(state.pos);
    if (code2 === 91) level++;
    else if (code2 === 93 && --level === 0) {
      end = state.pos;
      break;
    }
    state.parser.skipToken(state);
  }
  state.pos = oldPos;
  state.isInLabel = oldFlag;
  return end;
}
function withAngleDestinations(rule, unswap) {
  return (state, silent) => {
    const start = state.pos;
    const before = state.tokens.length;
    const ok = rule(state, silent);
    if (!ok || silent) return ok;
    const label = state.src.charCodeAt(start) === 33 ? start + 1 : start;
    const labelEnd = linkLabelEnd(state, label);
    if (labelEnd < 0 || state.src.charCodeAt(labelEnd + 1) !== 40) return ok;
    const raw = angleDestination(state.src, skipSpaces2(state.src, labelEnd + 2, state.posMax), state.posMax);
    if (raw === null) return ok;
    const token = state.tokens.slice(before).find((t) => t.type === "link_open" || t.type === "image");
    if (!token) return ok;
    const field = token.type === "image" ? "src" : "href";
    const undecoded = undecodedAngleDestination(token[field], raw, unswap);
    if (undecoded !== void 0) token[field] = undecoded;
    return ok;
  };
}
function withAutolinkSource(rule, unswap) {
  return (state, silent) => {
    const start = state.pos;
    const before = state.tokens.length;
    const ok = rule(state, silent);
    if (!ok || silent) return ok;
    const raw = state.src.slice(start + 1, state.pos - 1);
    const token = state.tokens.slice(before).find((t) => t.type === "link_open");
    if (!token) return ok;
    for (const prefix of ["", "mailto:"]) {
      try {
        if (token.href !== uriNormalized(utils.replaceEntities(prefix + raw))) continue;
      } catch {
        continue;
      }
      token.href = plainDestination(unswap(prefix + raw));
      break;
    }
    return ok;
  };
}
function entityRuleDecode(entity2) {
  const numeric = /^&#(x[\da-f]+|\d+);$/i.exec(entity2);
  if (!numeric) return utils.replaceEntities(entity2);
  const code2 = numeric[1][0].toLowerCase() === "x" ? parseInt(numeric[1].slice(1), 16) : parseInt(numeric[1], 10);
  return utils.isValidEntityCode(code2) ? utils.fromCodePoint(code2) : "\uFFFD";
}
function sourceSlice(view, source, from, to) {
  let out = "";
  let d = from;
  while (d < to) {
    const k = view.spanOf[d];
    if (k !== -1) {
      const span = view.spans[k];
      if (d === span.d0 && span.d1 <= to) {
        out += source.slice(span.s0, span.s1);
        d = span.d1;
      } else {
        const stop = Math.min(span.d1, to);
        out += view.text.slice(d, stop);
        d = stop;
      }
      continue;
    }
    let n = d;
    while (n < to && view.spanOf[n] === -1) n++;
    out += source.slice(view.at[d], view.at[d] + (n - d));
    d = n;
  }
  return out;
}
function withDecodedLinkify(rule, view) {
  return (state) => {
    const sources = /* @__PURE__ */ new Map();
    const before = /* @__PURE__ */ new Map();
    for (const block2 of state.tokens) {
      if (block2.type !== "inline" || !block2.children) continue;
      let viewed = false;
      for (const token of block2.children) {
        if (token.type !== "text" || !token.content) continue;
        const v = view(token.content);
        if (!v) continue;
        sources.set(token, { source: token.content, view: v });
        token.content = v.text;
        viewed = true;
      }
      if (viewed) before.set(block2, block2.children.slice());
    }
    const result = rule(state);
    for (const [block2, old] of before) {
      const now = block2.children ?? [];
      let k = 0;
      for (const token of old) {
        const pieces = [];
        if (now[k] === token) {
          pieces.push(now[k++]);
        } else {
          const length = token.content?.length ?? 0;
          let taken = 0;
          while (k < now.length && (taken < length || now[k].type === "link_close")) {
            const piece = now[k++];
            if (piece.type === "text") taken += piece.content?.length ?? 0;
            pieces.push(piece);
          }
        }
        const source = sources.get(token);
        if (!source) continue;
        let d = 0;
        let inLink = false;
        for (const piece of pieces) {
          if (piece.type === "link_open") inLink = true;
          else if (piece.type === "link_close") inLink = false;
          if (piece.type !== "text" || piece.content === void 0) continue;
          const length = piece.content.length;
          if (!inLink) piece.content = sourceSlice(source.view, source.source, d, d + length);
          d += length;
        }
      }
    }
    return result;
  };
}
function withAngleReferences(rule, unswap) {
  return (state) => {
    const parser = state.inline;
    const skipToken = parser.skipToken;
    let seen = [];
    let seenSet = /* @__PURE__ */ new Set();
    parser.skipToken = function(inline2) {
      if (!seenSet.has(inline2)) {
        seenSet.add(inline2);
        seen.push(inline2);
      }
      return skipToken.call(this, inline2);
    };
    const known = new Set(Object.keys(state.env.references ?? {}));
    const tokens = state.tokens;
    let result;
    try {
      result = rule({ ...state, tokens: [] });
      for (let i2 = 1; i2 < tokens.length - 1; i2++) {
        if (tokens[i2].type !== "inline" || tokens[i2 - 1].type !== "paragraph_open" || tokens[i2 + 1].type !== "paragraph_close") continue;
        const before = tokens[i2].content ?? "";
        seen = [];
        seenSet = /* @__PURE__ */ new Set();
        result = rule({ ...state, tokens: [tokens[i2 - 1], tokens[i2], tokens[i2 + 1]] });
        const references2 = state.env.references;
        if (!references2 || before.charCodeAt(0) !== 91) continue;
        readDefinitions(before, before.length - (tokens[i2].content ?? "").length, seen, references2, known, unswap);
      }
    } finally {
      parser.skipToken = skipToken;
    }
    return result;
  };
}
function destinationEnd(src, pos, max) {
  if (src.charCodeAt(pos) === 60) {
    const raw = angleDestination(src, pos, max);
    return raw === null ? -1 : pos + raw.length + 2;
  }
  const start = pos;
  let level = 0;
  while (pos < max) {
    const code2 = src.charCodeAt(pos);
    if (code2 === 32 || code2 < 32 || code2 === 127) break;
    if (code2 === 92 && pos + 1 < max) {
      pos += 2;
      continue;
    }
    if (code2 === 40 && ++level > 1) break;
    if (code2 === 41 && --level < 0) break;
    pos++;
  }
  return pos === start ? -1 : pos;
}
function titleEnd(src, pos, max) {
  let marker = src.charCodeAt(pos);
  if (marker !== 34 && marker !== 39 && marker !== 40) return -1;
  if (marker === 40) marker = 41;
  for (let at = pos + 1; at < max; at++) {
    const code2 = src.charCodeAt(at);
    if (code2 === marker) return at + 1;
    if (code2 === 92 && at + 1 < max) at++;
  }
  return -1;
}
function definitionEnd(src, labelEnd) {
  const max = src.length;
  if (src.charCodeAt(labelEnd + 1) !== 58) return -1;
  const end = destinationEnd(src, skipSpaces2(src, labelEnd + 2, max), max);
  if (end === -1) return -1;
  let pos = skipSpaces2(src, end + 1, max);
  pos = pos < max && end !== pos ? titleEnd(src, pos, max) : -1;
  if (pos === -1) pos = end;
  while (pos < max && src.charCodeAt(pos) === 32) pos++;
  return pos < max && src.charCodeAt(pos) !== 10 ? -1 : pos;
}
function readDefinitions(before, consumed, seen, references2, known, unswap) {
  const stateAt = /* @__PURE__ */ new Map();
  for (const inline2 of seen) stateAt.set(before.length - inline2.src.length, inline2);
  let at = 0;
  while (at < consumed) {
    const inline2 = stateAt.get(at);
    const labelEnd = inline2 ? at + linkLabelEnd(inline2, 0) : before.startsWith("[]", at) ? at + 1 : -1;
    if (labelEnd < at) return;
    const end = definitionEnd(before, labelEnd);
    if (end === -1) return;
    const key = before.slice(at + 1, labelEnd).trim().replace(/\s+/g, " ").toUpperCase();
    if (!known.has(key)) {
      known.add(key);
      const raw = angleDestination(before, skipSpaces2(before, labelEnd + 2, before.length), before.length);
      if (raw !== null && references2[key]) {
        const undecoded = undecodedAngleDestination(references2[key].href, raw, unswap);
        if (undecoded !== void 0) references2[key].href = undecoded;
      }
    }
    at = end;
    while (at < before.length && /\s/.test(before[at])) at++;
  }
}
function placeholderDelimiter(input) {
  if (input.includes("&")) input += decodeEntities(input);
  const free = PLACEHOLDER_DELIMITERS.find((d) => !input.includes(d));
  if (free) return free;
  const used = new Uint8Array(PRIVATE_DELIMITERS_TO - PRIVATE_DELIMITERS_FROM + 1);
  for (let i2 = 0; i2 < input.length; i2++) {
    const code2 = input.charCodeAt(i2);
    if (code2 >= PRIVATE_DELIMITERS_FROM && code2 <= PRIVATE_DELIMITERS_TO) used[code2 - PRIVATE_DELIMITERS_FROM] = 1;
  }
  const at = used.indexOf(0);
  if (at !== -1) return String.fromCharCode(PRIVATE_DELIMITERS_FROM + at);
  const size = used.length;
  const pairs = /* @__PURE__ */ new Set();
  for (let i2 = 0; i2 + 1 < input.length; i2++) {
    const first = input.charCodeAt(i2) - PRIVATE_DELIMITERS_FROM;
    const second = input.charCodeAt(i2 + 1) - PRIVATE_DELIMITERS_FROM;
    if (first >= 0 && first < size && second >= 0 && second < size) pairs.add(first * size + second);
  }
  let pair = 0;
  while (pairs.has(pair)) pair++;
  return String.fromCharCode(PRIVATE_DELIMITERS_FROM + Math.floor(pair / size), PRIVATE_DELIMITERS_FROM + pair % size);
}
function expandTabsLikeRemarkable(src) {
  if (!src.includes("	")) return src;
  const normalized = src.replace(/\u00a0/g, " ").replace(/\r[\n\u0085]|[\u2424\u2028\u0085]/g, "\n");
  const widths = [];
  let lineStart = 0;
  let lastTabPos = 0;
  for (let offset = 0; offset < normalized.length; offset++) {
    const code2 = normalized.charCodeAt(offset);
    if (code2 === 10) {
      lineStart = offset + 1;
      lastTabPos = 0;
    } else if (code2 === 9) {
      widths.push("    ".slice((offset - lineStart - lastTabPos) % 4));
      lastTabPos = offset - lineStart + 1;
    }
  }
  let k = 0;
  return src.replace(/\t/g, () => widths[k++]);
}
function restoreCodeEntities(unswap) {
  const restore = (token) => {
    if (token.type !== "code" && token.type !== "fence") return;
    if (token.content) token.content = unswap(token.content);
    if (token.params) token.params = unswap(token.params);
  };
  return (state) => {
    for (const token of state.tokens) {
      restore(token);
      if (token.type === "inline" && token.children) token.children.forEach(restore);
    }
    return true;
  };
}
var lolightPromise = null;
var lolightModule = null;
async function loadLolight() {
  if (typeof window !== "undefined") {
    return null;
  }
  if (lolightModule) {
    return lolightModule;
  }
  if (!lolightPromise) {
    lolightPromise = import('lolight').then((mod) => {
      lolightModule = mod.default || mod;
      return lolightModule;
    }).catch(() => {
      lolightModule = null;
      return null;
    });
  }
  return lolightPromise;
}
function getLolightInstance() {
  return lolightModule;
}
if (typeof window === "undefined") {
  loadLolight().catch(() => {
  });
}
var BLOCK_TAGS_ALTERNATION = "center|div|table|figure|section|article|aside|header|footer|nav|main";
var BLOCK_TAGS_SET = new Set(BLOCK_TAGS_ALTERNATION.split("|"));
function fixBlockLevelTagsInParagraphs(html) {
  const openingPattern = new RegExp(`<p>(<(?:${BLOCK_TAGS_ALTERNATION})(?:\\s[^>]*)?>)<\\/p>`, "gi");
  html = html.replace(openingPattern, "$1");
  const closingPattern = new RegExp(`<p>(<\\/(?:${BLOCK_TAGS_ALTERNATION})>)<\\/p>`, "gi");
  html = html.replace(closingPattern, "$1");
  const startPattern = new RegExp(`<p>(<(?:${BLOCK_TAGS_ALTERNATION})(?:\\s[^>]*)?>)(?:<br>)?\\s*`, "gi");
  html = html.replace(startPattern, "$1<p>");
  html = moveBlockClosingTagOutOfParagraph(html, BLOCK_TAGS_SET);
  html = html.replace(/<p>\s*<\/p>/g, "");
  html = html.replace(/<p><br>\s*<\/p>/g, "");
  return html;
}
function stripDocumentWrapper(html) {
  return html.replace(/ xmlns="http:\/\/www.w3.org\/1999\/xhtml"/g, "").replace(/^<\?xml[^?]*\?>/, "").replace(/^<!DOCTYPE[^>]*>/i, "").replace(/<\/?html(?=[\s/>])[^>]*>/g, "").replace(/<head(?=[\s/>])[^>]*>[\s\S]*?<\/head>/g, "").replace('<body id="root">', "").replace("</body>", "").trim();
}
function markdownToHTML(input, forApp, parentDomain = "ecency.com", seoContext, renderOptions) {
  input = withoutLoneSurrogates(input);
  input = internalizeLeoLinks(input);
  const md = new Remarkable({
    html: true,
    breaks: true,
    typographer: false,
    // Returning '' hands the block back to remarkable, which escapes it as
    // plain code. A raw `str` used to be returned, and token text was written
    // unescaped, so markup in a string literal (`"<i>hi</i>"`) rendered as
    // markup inside the code block.
    highlight: function(str) {
      if (str.length > MAX_HIGHLIGHT_LENGTH) {
        return "";
      }
      const lolightInstance = getLolightInstance();
      if (!lolightInstance) {
        return "";
      }
      try {
        const tokens = lolightInstance.tok(str);
        return tokens.map(
          (token) => `<span class="ll-${token[0]}">${escapeCode(token[1])}</span>`
        ).join("");
      } catch (err) {
        console.error(err);
      }
      return "";
    }
  }).use(linkify2).use(linearLinkify).use(boundedMarks).use(quotes).use(definitionLists);
  md.core.ruler.before("linkify", "decode_destinations", decodeDestinations, {});
  wrapRule(md.inline.ruler, "links", (rule) => withAngleDestinations(rule, (text3) => unswap(text3)));
  wrapRule(md.inline.ruler, "links", withPairedSource);
  wrapRule(md.inline.ruler, "autolink", (rule) => withAutolinkSource(rule, (text3) => unswap(text3)));
  wrapRule(md.inline.ruler, "autolink", withOriginalSource);
  wrapRule(md.core.ruler, "references", (rule) => withAngleReferences(rule, (text3) => unswap(text3)));
  wrapRule(md.core.ruler, "linkify", (rule) => withDecodedLinkify(rule, (text3) => linkifyView(text3)));
  wrapRule(md.core.ruler, "references", withPairedReferences);
  md.core.ruler.enable([
    "abbr"
  ]);
  md.block.ruler.enable([
    "footnote"
  ]);
  md.inline.ruler.enable([
    "footnote_inline",
    "ins",
    "mark",
    "sub",
    "sup"
  ]);
  const serializer = new xmldom.XMLSerializer();
  if (!input) {
    return "";
  }
  let output = "";
  ampEscapes = input.includes("\\&") && !hasAmpSentinel(input);
  const entities2 = forApp ? input.match(ENTITY_REGEX) : null;
  const entityPlaceholders = [];
  const delimiter = entities2 ? placeholderDelimiter(input) : null;
  const placeholderRe = delimiter ? new RegExp(`${delimiter}(0|[1-9]\\d*)${delimiter}`, "g") : null;
  const linkifyView = (source) => {
    if (!placeholderRe || !delimiter || !source.includes(delimiter)) return null;
    let text3 = "";
    const at = [];
    const spanOf = [];
    const spans = [];
    let last = 0;
    for (const m of regexMatches(source, placeholderRe)) {
      const start = m.index ?? 0;
      const entity2 = entityPlaceholders[+m[1]];
      if (entity2 === void 0) continue;
      for (let i2 = last; i2 < start; i2++) {
        at.push(i2);
        spanOf.push(-1);
      }
      text3 += source.slice(last, start);
      const decoded = entityRuleDecode(entity2);
      spans.push({ d0: text3.length, d1: text3.length + decoded.length, s0: start, s1: start + m[0].length });
      for (let i2 = 0; i2 < decoded.length; i2++) {
        at.push(i2 === 0 ? start : start + m[0].length);
        spanOf.push(spans.length - 1);
      }
      text3 += decoded;
      last = start + m[0].length;
    }
    for (let i2 = last; i2 < source.length; i2++) {
      at.push(i2);
      spanOf.push(-1);
    }
    at.push(source.length);
    spanOf.push(-1);
    return { text: text3 + source.slice(last), at, spanOf, spans };
  };
  const unswap = (text3) => placeholderRe ? text3.replace(placeholderRe, (placeholder, index) => entityPlaceholders[+index] ?? placeholder) : text3;
  if (entities2 && delimiter) {
    input = expandTabsLikeRemarkable(input);
    const indexOf2 = /* @__PURE__ */ new Map();
    for (const entity2 of entities2) {
      if (!indexOf2.has(entity2)) {
        indexOf2.set(entity2, entityPlaceholders.length);
        entityPlaceholders.push(entity2);
      }
    }
    const escaped = (text3, at) => {
      let k = at - 1;
      while (k >= 0 && text3.charCodeAt(k) === 92) k--;
      return (at - 1 - k) % 2 === 1;
    };
    const swap = (text3) => text3.replace(ENTITY_REGEX, (entity2, ...rest) => {
      const at = rest[rest.length - 2];
      return escaped(text3, at) ? entity2 : `${delimiter}${indexOf2.get(entity2)}${delimiter}`;
    });
    let protectedInput = "";
    let last = 0;
    for (const m of regexMatches(input, URL_RUN)) {
      const at = m.index ?? 0;
      protectedInput += swap(input.slice(last, at)) + m[0];
      last = at + m[0].length;
    }
    input = protectedInput + swap(input.slice(last));
    md.core.ruler.before("linkify", "restore_code_entities", restoreCodeEntities(unswap), {});
  }
  const untransformed = { ...renderOptions, untransformed: true };
  const nonce = createRenderNonce();
  withPlaceholderDelimiter(delimiter, () => {
    try {
      output = md.render(input);
      if (ampEscapes) output = sourceAmp(output);
      output = fixBlockLevelTagsInParagraphs(output);
      const doc = DOMParser.parseFromString(`<body id="root">${removeDuplicateAttributes(output)}</body>`, "text/html");
      stripAuthorMarkers(doc);
      traverse(doc, forApp, 0, { firstImageFound: false }, parentDomain, seoContext, renderOptions);
      directText(doc);
      output = serializer.serializeToString(doc, xmldomNodeFilter(nonce));
    } catch (error) {
      try {
        const preSanitized = sanitizeHtml(output, { ...renderOptions, beforeTransform: true });
        const dom = htmlparser2__namespace.parseDocument(preSanitized, {
          // lenient options - don't throw on malformed HTML
          lowerCaseTags: false,
          lowerCaseAttributeNames: false
        });
        const repairedHtml = domSerializer(dom.children);
        const doc = DOMParser.parseFromString(`<body id="root">${removeDuplicateAttributes(repairedHtml)}</body>`, "text/html");
        stripAuthorMarkers(doc);
        traverse(doc, forApp, 0, { firstImageFound: false }, parentDomain, seoContext, renderOptions);
        directText(doc);
        output = serializer.serializeToString(doc, xmldomNodeFilter(nonce));
      } catch (fallbackError) {
        output = sanitizeHtml(output || (ampEscapes ? sourceAmp(md.render(input)) : md.render(input)), untransformed);
      }
    }
  });
  if (output && entityPlaceholders.length > 0) {
    output = unswap(output);
  }
  output = stripDocumentWrapper(output);
  return sanitizeHtml(output, { ...renderOptions, renderNonce: nonce });
}

// src/methods/simple-markdown-to-html.method.ts
var mdInstance = null;
function getMd() {
  if (!mdInstance) {
    mdInstance = new Remarkable({
      html: true,
      breaks: true,
      typographer: false
    }).use(linkify2).use(linearLinkify).use(boundedMarks).use(quotes);
  }
  return mdInstance;
}
function simpleMarkdownToHTML(input) {
  if (!input) return "";
  const html = getMd().render(withoutLoneSurrogates(input));
  return sanitizeHtml(html);
}
var cache = new lruCache.LRUCache({ max: 500 });
function setCacheSize(size) {
  cache = new lruCache.LRUCache({ max: size });
}
var MEMO_MISS = /* @__PURE__ */ Symbol("memo-miss");
function entryMemoGet(key, body, meta) {
  const slot = cache.get(key);
  if (slot === void 0 || slot.body !== body || slot.meta !== meta) {
    return MEMO_MISS;
  }
  return slot.value;
}
function entryMemoSet(key, body, meta, value) {
  cache.set(key, { body, meta, value });
}

// src/markdown-2-html.ts
var isNodeRuntime = typeof process !== "undefined" && typeof process?.versions?.node === "string";
var slowRenderThresholdMs = isNodeRuntime ? 500 : 0;
function setSlowRenderThresholdMs(ms) {
  slowRenderThresholdMs = Math.max(0, ms);
}
function logIfSlow(durationMs, context) {
  if (slowRenderThresholdMs > 0 && durationMs >= slowRenderThresholdMs) {
    console.warn(
      `[render-helper] slow markdown render: ${durationMs.toFixed(0)}ms ${context}`
    );
  }
}
function markdown2Html(obj, forApp = true, _webp = false, parentDomain = "ecency.com", seoContext, renderOptions) {
  if (typeof obj === "string") {
    const cleanedStr = cleanReply(obj);
    const t02 = performance.now();
    const res2 = markdownToHTML(cleanedStr, forApp, parentDomain, seoContext, renderOptions);
    logIfSlow(performance.now() - t02, `body_len=${obj.length}`);
    return res2;
  }
  const key = `${makeEntryCacheKey(obj)}-md-${forApp ? "app" : "site"}-${parentDomain}${seoContext ? `-seo${seoContext.authorReputation ?? ""}-${seoContext.postPayout ?? ""}` : ""}${renderOptions?.embedVideosDirectly ? "-embed" : ""}${renderOptions?.inertAuthorAndTagChips ? "-inert" : ""}${renderOptions?.externalProfileBase ? "-ext" + renderOptions.externalProfileBase : ""}${renderOptions?.preserveImageDimensions ? "-imgdim" : ""}${renderOptions?.idScope ? "-id" + renderOptions.idScope : ""}`;
  const item = entryMemoGet(key, obj.body);
  if (item !== MEMO_MISS) {
    return item;
  }
  const cleanBody = cleanReply(obj.body);
  const t0 = performance.now();
  const res = markdownToHTML(cleanBody, forApp, parentDomain, seoContext, renderOptions);
  logIfSlow(
    performance.now() - t0,
    `author=@${obj.author} permlink=${obj.permlink} body_len=${obj.body?.length ?? 0}`
  );
  entryMemoSet(key, obj.body, void 0, res);
  return res;
}

// src/create-doc.ts
function createDoc(html) {
  if (html.trim() === "") {
    return null;
  }
  const cleanedHtml = removeDuplicateAttributes(html);
  try {
    return DOMParser.parseFromString(`<body>${cleanedHtml}</body>`, "text/html");
  } catch {
    return null;
  }
}
var BACKTICK_FENCE_RE = /```[\s\S]*?```/g;
var TILDE_FENCE_RE = /~~~[\s\S]*?~~~/g;
var INLINE_CODE_RE = /`[^`\n]*`/g;
var OPEN_TAG_NAME_END = /[\t\f\r />]/;
var CLOSE_TAG_NAME_END = /[\s>]/;
function isWholeTagName(lower, idx, end) {
  const next = lower[idx];
  return next === void 0 || end.test(next);
}
function findTag(lower, tag, from, end) {
  let at = lower.indexOf(tag, from);
  while (at !== -1 && !isWholeTagName(lower, at + tag.length, end)) {
    at = lower.indexOf(tag, at + tag.length);
  }
  return at;
}
function findOpenTagEnd(lower, openAt, budget) {
  let quote = "";
  for (let i2 = openAt + 1; i2 < lower.length; i2++) {
    if (budget && --budget.left < 0) return -1;
    const c = lower[i2];
    if (c === "\n") return NaN;
    if (quote) {
      if (c === quote) quote = "";
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === ">") {
      return lower[i2 - 1] === "/" ? NaN : i2;
    }
  }
  return -1;
}
var HTML_BLOCK_TAGS = /* @__PURE__ */ new Set([
  "article",
  "aside",
  "button",
  "blockquote",
  "body",
  "canvas",
  "caption",
  "col",
  "colgroup",
  "dd",
  "div",
  "dl",
  "dt",
  "embed",
  "fieldset",
  "figcaption",
  "figure",
  "footer",
  "form",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hgroup",
  "hr",
  "iframe",
  "li",
  "map",
  "object",
  "ol",
  "output",
  "p",
  "pre",
  "progress",
  "script",
  "section",
  "style",
  "table",
  "tbody",
  "td",
  "textarea",
  "tfoot",
  "th",
  "tr",
  "thead",
  "ul",
  "video"
]);
var HTML_BLOCK_LINE_RE = /^ {0,3}<(?:[!?]|([a-z]{1,15})[\s/>]|\/([a-z]{1,15})[\s>])/;
var BLOCKQUOTE_PREFIX_RE = /^ {0,3}> ?/;
var LIST_PREFIX_RE = /^(?:[-*+]|\d{1,9}[.)]) +/;
function markLines(lower) {
  const block2 = new Uint8Array(lower.length);
  const code2 = new Uint8Array(lower.length);
  let inBlock = false;
  let listIndent = 0;
  let nestedItem = false;
  let lineStart = 0;
  while (lineStart <= lower.length) {
    let lineEnd = lower.indexOf("\n", lineStart);
    if (lineEnd === -1) lineEnd = lower.length;
    let line = lower.slice(lineStart, lineEnd);
    if (inBlock) {
      if (line.trim() === "") {
        inBlock = false;
        listIndent = 0;
        nestedItem = false;
      } else {
        block2.fill(1, lineStart, lineEnd);
      }
      lineStart = lineEnd + 1;
      continue;
    }
    let stripped = 0;
    let sawList = false;
    let lastWasList = false;
    let inlineRemainder = false;
    for (; ; ) {
      const bq = BLOCKQUOTE_PREFIX_RE.exec(line);
      if (bq) {
        line = line.slice(bq[0].length);
        stripped += bq[0].length;
        lastWasList = false;
        inlineRemainder = false;
        continue;
      }
      const lm = LIST_PREFIX_RE.exec(line);
      if (lm) {
        line = line.slice(lm[0].length);
        stripped += lm[0].length;
        if (lastWasList) inlineRemainder = true;
        sawList = true;
        lastWasList = true;
        continue;
      }
      break;
    }
    if (sawList) {
      listIndent = stripped;
      nestedItem = inlineRemainder;
    } else if (listIndent > 0 && line.trim() !== "") {
      let indent = 0;
      while (indent < listIndent && line[indent] === " ") indent++;
      if (indent >= Math.min(listIndent, 2)) {
        line = line.slice(indent);
        inlineRemainder = nestedItem;
      } else {
        listIndent = 0;
        nestedItem = false;
      }
    }
    const blank = line.trim() === "";
    if (blank) {
      inBlock = false;
      listIndent = 0;
      nestedItem = false;
    } else if (inlineRemainder) {
      inBlock = false;
    } else if (!inBlock && /^(?: {4}|\t)/.test(line)) {
      code2.fill(1, lineStart, lineEnd);
    } else if (!inBlock) {
      const m = HTML_BLOCK_LINE_RE.exec(line);
      if (m) {
        const tag = m[1] ?? m[2];
        inBlock = tag === void 0 || HTML_BLOCK_TAGS.has(tag);
      }
    }
    if (inBlock && !blank) block2.fill(1, lineStart, lineEnd);
    lineStart = lineEnd + 1;
  }
  return { block: block2, code: code2 };
}
var blankChars = (s) => s.replace(/[^\n]/g, " ");
function blankMatches(text3, re) {
  return text3.replace(re, blankChars);
}
function blankSpans(input, open, close, tagNames, blockMask) {
  const { text: text3, lower } = input;
  const findOpen = (from2) => {
    if (!tagNames) return lower.indexOf(open, from2);
    let at = findTag(lower, open, from2, OPEN_TAG_NAME_END);
    while (at !== -1 && (Number.isNaN(findOpenTagEnd(lower, at)) || blockMask !== null && !blockMask[at])) {
      at = findTag(lower, open, at + open.length, OPEN_TAG_NAME_END);
    }
    return at;
  };
  const findClose = (from2) => tagNames ? findTag(lower, close, from2, CLOSE_TAG_NAME_END) : lower.indexOf(close, from2);
  let start = findOpen(0);
  if (start === -1) return input;
  const textParts = [];
  const lowerParts = [];
  let from = 0;
  while (start !== -1) {
    const end = findClose(start + open.length);
    let to;
    if (end === -1) {
      to = text3.length;
    } else if (tagNames) {
      const gt = lower.indexOf(">", end + close.length);
      to = gt === -1 ? text3.length : gt + 1;
    } else {
      to = end + close.length;
    }
    const blanked = blankChars(lower.slice(start, to));
    textParts.push(text3.slice(from, start), blanked);
    lowerParts.push(lower.slice(from, start), blanked);
    from = to;
    start = to >= text3.length ? -1 : findOpen(to);
  }
  textParts.push(text3.slice(from));
  lowerParts.push(lower.slice(from));
  return { text: textParts.join(""), lower: lowerParts.join("") };
}
function blankMasked(input, mask) {
  let text3 = "";
  let lower = "";
  let from = 0;
  for (let i2 = 0; i2 < mask.length; i2++) {
    if (!mask[i2]) continue;
    let j = i2;
    while (j < mask.length && mask[j]) j++;
    text3 += input.text.slice(from, i2) + blankChars(input.text.slice(i2, j));
    lower += input.lower.slice(from, i2) + blankChars(input.lower.slice(i2, j));
    from = j;
    i2 = j;
  }
  if (from === 0) return input;
  return { text: text3 + input.text.slice(from), lower: lower + input.lower.slice(from) };
}
function stripHiddenRegions(text3) {
  let spellings = { text: text3, lower: asciiLower(text3) };
  const { block: blockMask, code: codeMask } = markLines(spellings.lower);
  spellings = blankMasked(spellings, codeMask);
  spellings = blankSpans(spellings, "<!--", "-->", false, null);
  spellings = blankSpans(spellings, "<style", "</style", true, null);
  spellings = blankSpans(spellings, "<script", "</script", true, null);
  spellings = blankSpans(spellings, "<pre", "</pre", true, blockMask);
  spellings = blankSpans(spellings, "<code", "</code", true, blockMask);
  return spellings.text;
}
var MD_IMAGE_RE = /!\[(?:[^[\]\n\\]|\\[^\n]|\\(?=\n)|\n(?! *\n)|\[(?:[^[\]\n\\]|\\[^\n]|\\(?=\n)|\n(?! *\n)|\[(?:[^[\]\n\\]|\\[^\n]|\\(?=\n)|\n(?! *\n))*\])*\])*\]\( *(?:\n *)?(?:<((?:[^<>\n\\]|\\[^\n]){1,2048})>|((?:[^)\\\u0000-\u0020\u007f]|\\[\s\S]){1,2048}))(?:(?= |\n) *(?:\n *)?(?:"(?:[^"\n]|\n(?! *\n))*"|'(?:[^'\n]|\n(?! *\n))*'))? *(?:\n *)?\)/;
function escapedAt(text3, pos) {
  let k = pos - 1;
  while (k >= 0 && text3.charCodeAt(k) === 92) k--;
  return (pos - 1 - k) % 2 === 1;
}
var STRAY_PCT_RE = /%(?![\da-f]{2})/i;
function angleAsPlain(raw, ampEscapes2) {
  return plainDestination(withoutLoneSurrogates(unescapeDestination(raw, ampEscapes2)));
}
var PARSER_REWRITTEN_RE = /[\u00a0\t\r\u2424\u2028\u0085]/;
var PARSER_NEWLINES_RE = /\r[\n\u0085]|[\u2424\u2028\u0085]/g;
function parserInput(raw) {
  const body = internalizeLeoLinks(cleanReply(raw));
  if (!PARSER_REWRITTEN_RE.test(body)) return body;
  let str = body.replace(/\u00a0/g, " ").replace(PARSER_NEWLINES_RE, "\n");
  if (str.indexOf("	") >= 0) {
    let lineStart = 0;
    let lastTabPos = 0;
    const source = str;
    str = source.replace(/[\n\t]/g, (match, offset) => {
      if (source.charCodeAt(offset) === 10) {
        lineStart = offset + 1;
        lastTabPos = 0;
        return match;
      }
      const spaces = "    ".slice((offset - lineStart - lastTabPos) % 4);
      lastTabPos = offset - lineStart + 1;
      return spaces;
    });
  }
  return str;
}
var BLOCK_START_LINE_RE = /\n *(?:#{1,6}(?=[ \n]|$)|>|[-*+](?=[ \n]|$)|\d+[.)](?=[ \n]|$)|`{3,}|~{3,}|<[!?]|(?:[-*_] *){3,}(?=\n|$)|=+ *(?=\n|$)|[-:][-:| ]*(?=\n|$)|[:~] |\[\^[^\]\n]*\]:|\|)/;
var HTML_LINE_TAG_RE = /\n {0,3}<\/?([A-Za-z][A-Za-z0-9-]*)/g;
function opensBlockInside(text3) {
  if (BLOCK_START_LINE_RE.test(text3)) return true;
  for (const m of regexMatches(text3, HTML_LINE_TAG_RE)) {
    if (HTML_BLOCK_TAGS.has(m[1].toLowerCase())) return true;
  }
  return false;
}
var MD_IMAGE_PRESENT_RE = /!\[[^[\]]*(?:\]\(\s*[^\s)]|\[)/g;
function firstUnescapedImage(text3, re) {
  re.lastIndex = 0;
  let m;
  while ((m = re.exec(text3)) !== null) {
    if (!escapedAt(text3, m.index) || escapedLabelHoldsUrl(m[0])) return m;
    re.lastIndex = m.index + 2;
  }
  return null;
}
function escapedLabelHoldsUrl(match) {
  const close = match.lastIndexOf("](");
  return match.slice(0, close === -1 ? match.length : close).includes("://");
}
var MD_IMAGE_RE_G = new RegExp(MD_IMAGE_RE.source, "g");
var MD_IMAGE_HEAD_RE = new RegExp(MD_IMAGE_RE.source.slice(0, MD_IMAGE_RE.source.indexOf("\\]\\(") + 4), "y");
function knownLabelCloses(cleaned) {
  const closes = /* @__PURE__ */ new Set();
  const untrusted = [];
  for (const m of regexMatches(cleaned, MD_IMAGE_RE_G)) {
    if (escapedAt(cleaned, m.index ?? 0)) continue;
    MD_IMAGE_HEAD_RE.lastIndex = m.index ?? 0;
    if (MD_IMAGE_HEAD_RE.exec(cleaned)) closes.add(MD_IMAGE_HEAD_RE.lastIndex - 2);
  }
  for (const m of regexMatches(cleaned, MD_LINK_RE)) {
    const open = m.index ?? 0;
    const close = open + 1 + m[1].length;
    if (escapedAt(cleaned, open) || escapedAt(cleaned, close)) continue;
    if (
      // The pattern is looser than the parser: a blank line ends the
      // paragraph, `[x][y](url)` is a reference link followed by text, an
      // angle destination must end the destination, and a `(` in a plain one
      // may be one the parser balances further on.
      /\n[ \t]*\n/.test(m[0]) || cleaned[open - 1] === "]" || /[<>]/.test(m[2]) && !/^<[^<>]*>$/.test(m[2]) || !m[2].startsWith("<") && m[2].includes("(")
    ) {
      untrusted.push([close + 2, open + m[0].length]);
      continue;
    }
    closes.add(close);
  }
  return { closes, untrusted };
}
function labelCloseBefore(text3, idx) {
  let k = idx - 1;
  if (text3[k] === "<") k--;
  while (k >= 0 && text3[k] === " ") k--;
  if (text3[k] === "\n") {
    k--;
    while (k >= 0 && text3[k] === " ") k--;
  }
  return text3[k] === "(" && text3[k - 1] === "]" ? k - 1 : -1;
}
var DROPPED_IMAGE_RE = /!\[[^[\]\n\\`<>]*\]\((https?:\/\/[^\s()<>[\]\\`&"']+)\)/y;
function droppedImageEnd(text3, pos) {
  DROPPED_IMAGE_RE.lastIndex = pos;
  const m = DROPPED_IMAGE_RE.exec(text3);
  if (!m || m[1].length <= MAX_PROXIED_URL_LENGTH || m[1].startsWith(`${getProxyBase()}/`)) return -1;
  const url = m[1];
  if (url.includes("%")) {
    const escapes = url.match(PERCENT_ESCAPE_G)?.length ?? 0;
    if (url.length - 3 * escapes <= MAX_PROXIED_URL_LENGTH) return -1;
  }
  return DROPPED_IMAGE_RE.lastIndex;
}
var DROPPED_IMAGE_G = new RegExp(DROPPED_IMAGE_RE.source, "g");
var PERCENT_ESCAPE_G = /%[\da-f]{2}/gi;
function onlyDroppedBefore(text3, pos) {
  return !text3.slice(0, pos).replace(DROPPED_IMAGE_G, "").trim();
}
function hasUndecidedImage(text3, seen) {
  const re = MD_IMAGE_PRESENT_RE;
  re.lastIndex = 0;
  let m;
  while ((m = re.exec(text3)) !== null) {
    if (escapedAt(text3, m.index) && !escapedLabelHoldsUrl(m[0])) {
      re.lastIndex = m.index + 2;
      continue;
    }
    const end = droppedImageEnd(text3, m.index);
    if (end === -1) return true;
    seen.dropped = true;
    re.lastIndex = end;
  }
  return false;
}
var IMG_OPEN_RE = /<img\b/gi;
var ATTRIBUTE_NAME_RE = /[A-Za-z_:][\w.:-]*/y;
var ATTRIBUTE_VALUE_RE = /"([^"]*)"|'([^']*)'|[^\s"'=<>`]+/y;
var TAG_END_RE = /\/?>/y;
var BLOCK_START_CHARS = "-*_=#>+|<`~:[0123456789";
function tagBreaksParagraph(text3, from, to, footnotes) {
  let multiline = false;
  for (let k = from; k < to; k++) {
    const c = text3[k];
    if (c !== "\n" && !(c === "\r" && text3[k + 1] !== "\n")) continue;
    multiline = true;
    let j = k + 1;
    while (j < to && (text3[j] === " " || text3[j] === "	")) j++;
    if (j >= to || text3[j] === "\n" || text3[j] === "\r" || BLOCK_START_CHARS.includes(text3[j])) return true;
    k = j - 1;
  }
  if (!multiline) return false;
  if (footnotes) return true;
  let lineStart = from;
  while (lineStart > 0 && text3[lineStart - 1] !== "\n" && text3[lineStart - 1] !== "\r") lineStart--;
  return /[#|[]/.test(text3.slice(lineStart, from));
}
var SPACE_CHARS = " 	\n\r\f";
function skipSpaces3(text3, i2) {
  while (i2 < text3.length && SPACE_CHARS.includes(text3[i2])) i2++;
  return i2;
}
function matchHtmlImage(text3, marksOf) {
  const footnotes = text3.includes("[^");
  IMG_OPEN_RE.lastIndex = 0;
  let m;
  let tagMarks = null;
  while ((m = IMG_OPEN_RE.exec(text3)) !== null) {
    const start = m.index;
    tagMarks ??= marksOf();
    if (tagMarks[start] === 1) return { index: start, src: "", dashed: false, undecided: true };
    let i2 = start + 4;
    let found = null;
    let srcSeen = false;
    for (; ; ) {
      const spaced = skipSpaces3(text3, i2);
      TAG_END_RE.lastIndex = spaced;
      if (TAG_END_RE.exec(text3)) {
        i2 = TAG_END_RE.lastIndex;
        break;
      }
      ATTRIBUTE_NAME_RE.lastIndex = spaced;
      const named = spaced > i2 ? ATTRIBUTE_NAME_RE.exec(text3) : null;
      if (!named) return null;
      i2 = ATTRIBUTE_NAME_RE.lastIndex;
      let value;
      const eq = skipSpaces3(text3, i2);
      if (text3[eq] === "=") {
        ATTRIBUTE_VALUE_RE.lastIndex = skipSpaces3(text3, eq + 1);
        const v = ATTRIBUTE_VALUE_RE.exec(text3);
        if (v) {
          i2 = ATTRIBUTE_VALUE_RE.lastIndex;
          value = v[1] ?? v[2];
        }
      }
      const name = asciiLower(named[0]);
      if (name === "src") {
        if (!srcSeen && !found && value) found = { index: start, src: value, dashed: false };
        srcSeen = true;
      } else if (!found && !srcSeen && value && name.endsWith("src") && /\W/.test(name[name.length - 4])) {
        found = { index: start, src: value, dashed: true };
      }
    }
    if (tagBreaksParagraph(text3, start, i2, footnotes)) return null;
    if (found) return found;
    IMG_OPEN_RE.lastIndex = i2;
  }
  return null;
}
var URL_TOKEN_RE2 = /https?:\/\/(?:[^\s<>"'()[\]&]|&(?!lt;|gt;))+/gi;
var YOUTUBE_ID_RE = /^[^"&?/\s]{11}$/;
function imageToken(token) {
  const end = imageUrlEnd(token);
  if (end === -1) return null;
  const url = token.slice(0, end);
  return SAFE_URL_RE.test(url) ? url : null;
}
function youtubeIdOf(url) {
  const m = /^https?:\/\/([^/?#]+)/i.exec(url);
  if (!m) return null;
  const host = m[1].toLowerCase();
  const isShort = host === "youtu.be";
  const isFull = host === "youtube.com" || host.endsWith(".youtube.com");
  if (!isShort && !isFull) return null;
  const rest = url.slice(m[0].length);
  const hashAt = rest.indexOf("#");
  const beforeHash = hashAt === -1 ? rest : rest.slice(0, hashAt);
  const qAt = beforeHash.indexOf("?");
  const path = qAt === -1 ? beforeHash : beforeHash.slice(0, qAt);
  const query = qAt === -1 ? "" : beforeHash.slice(qAt + 1);
  const candidate = (value) => {
    const id = value === void 0 ? "" : value.slice(0, 11);
    return YOUTUBE_ID_RE.test(id) ? id : null;
  };
  if (isFull && query) {
    for (const part of query.split("&")) {
      if (part.startsWith("v=")) {
        const id = candidate(part.slice(2));
        if (id) return id;
      }
    }
  }
  const segments = path.split("/").filter((seg) => seg.length > 0);
  if (isShort) return candidate(segments[0]);
  if (segments.length >= 2 && ["v", "e", "embed", "shorts"].includes(segments[0].toLowerCase())) {
    return candidate(segments[1]);
  }
  if (segments.length >= 3) return candidate(segments[segments.length - 1]);
  return null;
}
function isAutolinkAt(text3, idx) {
  return /^https?:\/\//i.test(text3.slice(idx, idx + 8));
}
function markInsideTags(text3) {
  const marks = new Uint8Array(text3.length);
  let inTag = false;
  let quote = "";
  for (let i2 = 0; i2 < text3.length; i2++) {
    const c = text3[i2];
    if (!inTag) {
      if (c === "<" && i2 + 1 < text3.length && /[A-Za-z/!?]/.test(text3[i2 + 1]) && !isAutolinkAt(text3, i2 + 1)) {
        inTag = true;
        marks[i2] = 2;
      }
      continue;
    }
    marks[i2] = 1;
    if (quote) {
      if (c === quote) quote = "";
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === ">") {
      inTag = false;
    }
  }
  return marks;
}
function isStandalone(scan, idx) {
  if (scan.inTag[idx]) return false;
  if (idx === 0) return true;
  const text3 = scan.text;
  const prev = text3[idx - 1];
  if (/[\w/.:%?&=#[-]/.test(prev)) return false;
  const prev2 = idx > 1 ? text3[idx - 2] : "";
  if (prev === "(" && prev2 === "]") return false;
  return true;
}
function* standaloneMatches(scan, classify) {
  for (const m of regexMatches(scan.text, URL_TOKEN_RE2)) {
    const idx = m.index ?? 0;
    if (!isStandalone(scan, idx)) continue;
    const value = classify(m[0]);
    if (value !== null) yield { url: value, pos: idx };
  }
}
var HREF_ATTR_RE = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i;
function hasGluedAttribute(tag) {
  let quote = "";
  for (let i2 = 0; i2 < tag.length; i2++) {
    const c = tag[i2];
    if (quote) {
      if (c === quote) {
        quote = "";
        const next = tag[i2 + 1];
        if (next !== void 0 && /[A-Za-z]/.test(next)) return true;
      }
    } else if (c === '"' || c === "'") {
      quote = c;
    }
  }
  return false;
}
var MD_LINK_RE = /\[([^[\]]*)\]\(\s*([^)\s[]+)(?:\s+["'][^"']*["'])?\s*\)/g;
var SAFE_URL_RE = /^https?:\/\//i;
var IMG_EXT_RE = /\.(?:tiff?|jpe?g|gif|png|svg|ico|heic|webp|arw)/i;
var isImageHref = (href) => SAFE_URL_RE.test(href) && IMG_EXT_RE.test(href) && imageUrlEnd(href) !== -1;
function promotesToImage(label, href) {
  const deAmp = (value) => value.replace(/&amp;/g, "&");
  const serialized = decodeCompleteReferences(label.trim()).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return deAmp(decodeCompleteReferences(href.trim())) === deAmp(serialized);
}
var CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
var AUTOLINK_ALNUM = /[\p{L}\p{Nd}\p{M}]/u;
var AUTOLINK_EMOJI = /[\u2700-\u27bf\udde6-\uddff\ud800-\udbff\udc00-\udfff\ufe0e\ufe0f\u0300-\u036f\ufe20-\ufe23\u20d0-\u20f0\ud83c\udffb-\udfff\u200d\u3299\u3297\u303d\u3030\u24c2\ud83c\udd70-\udd71\udd7e-\udd7f\udd8e\udd91-\udd9a\udde6-\uddff\ude01-\ude02\ude1a\ude2f\ude32-\ude3a\ude50-\ude51\u203c\u2049\u25aa-\u25ab\u25b6\u25c0\u25fb-\u25fe\u00a9\u00ae\u2122\u2139\udc04\u2600-\u26FF\u2b05\u2b06\u2b07\u2b1b\u2b1c\u2b50\u2b55\u231a\u231b\u2328\u23cf\u23e9-\u23f3\u23f8-\u23fa\udccf\u2935\u2934\u2190-\u21ff]/;
var AUTOLINK_PUNCT = "-+&@#/%=~_()|'$*[]{}?!:,.;^\u2713";
var AUTOLINK_END = "-+&@#/%=~_()|'$*[]{}\u2713";
var autolinkWordChar = (c) => AUTOLINK_ALNUM.test(c) || AUTOLINK_EMOJI.test(c);
var AUTOLINK_CLOSE = { ")": "(", "]": "[", "}": "{" };
function autolinkUrlEnd(text3) {
  const scheme = /^https?:\/\//i.exec(text3);
  if (!scheme) return 0;
  const hostStart = scheme[0].length;
  let end = hostStart;
  let pos = hostStart;
  while (pos < text3.length && autolinkWordChar(text3[pos])) {
    let k = pos;
    let lastWord = pos;
    while (k < text3.length && (autolinkWordChar(text3[k]) || text3[k] === "-" || text3[k] === "_")) {
      if (autolinkWordChar(text3[k])) lastWord = k;
      k++;
    }
    end = lastWord + 1;
    if (text3[end] !== "." || !autolinkWordChar(text3[end + 1] ?? "")) break;
    pos = end + 1;
  }
  if (end === hostStart) return 0;
  const port = /^:[0-9]+/.exec(text3.slice(end));
  if (port) end += port[0].length;
  if (end < text3.length && "/?#".includes(text3[end])) {
    let last = end + 1;
    for (let i2 = end + 1; i2 < text3.length; i2++) {
      const c = text3[i2];
      const word = autolinkWordChar(c);
      if (!word && !AUTOLINK_PUNCT.includes(c)) break;
      if (word || AUTOLINK_END.includes(c)) last = i2 + 1;
    }
    end = last;
  }
  if (text3[end - 1] === "?") end--;
  const open = AUTOLINK_CLOSE[text3[end - 1]];
  if (open) {
    let depth = 0;
    for (let i2 = 0; i2 < end - 1; i2++) {
      if (text3[i2] === open) depth++;
      else if (text3[i2] === text3[end - 1]) depth = Math.max(depth - 1, 0);
    }
    if (depth === 0) return end - 1;
  }
  let tld = -1;
  let dotOk = false;
  for (let i2 = hostStart; i2 < end; i2++) {
    const c = text3[i2];
    if (c === ".") {
      dotOk = i2 > hostStart && text3[i2 - 1] !== ".";
    } else if (c === "-" || autolinkWordChar(c)) {
      if (dotOk) tld = i2 + 1;
    } else {
      break;
    }
  }
  if (tld !== -1 && tld < end && !/[-.A-Za-z0-9:/?#]/.test(text3[tld])) return tld;
  return end;
}
function withoutTrailingPunctuation(url, after) {
  if (after.startsWith(")") || /^<\/a[\s>]/i.test(after)) return url;
  let end = url.length;
  while (end > 0) {
    const c = url[end - 1];
    if (c === ";" && /&#?[a-z\d]+$/i.test(url.slice(Math.max(0, end - 34), end - 1))) break;
    if (!".,;:!?".includes(c)) break;
    end--;
  }
  return url.slice(0, end);
}
var HTML_TEXT_URL_RE = /^https?:\/\/(?:[^\s<>"'&]|&(?!lt;|gt;))+/i;
function decodeHtmlText(text3) {
  return text3.replace(/&(?:#\d{1,7};?|#[xX][\da-fA-F]{1,6};?|([A-Za-z][A-Za-z\d]{0,31});?)/g, (ref, name) => {
    if (name === void 0) return decodeEntities(ref);
    const whole = entities$1.decodeHTMLStrict(`&${name};`);
    return whole === `&${name};` ? ref : whole;
  });
}
var asciiLower = (text3) => text3.replace(/[A-Z]+/g, (run) => run.toLowerCase());
function htmlTextImageUrl(body, pos) {
  let end = pos;
  while (end < body.length && !/[\s<]/.test(body[end])) end++;
  const token = HTML_TEXT_URL_RE.exec(decodeHtmlText(body.slice(pos, end)))?.[0];
  if (!token) return null;
  const urlEnd = imageUrlEnd(token);
  return urlEnd === -1 ? null : token.slice(0, urlEnd);
}
function firstBodyImageRawUrl(raw) {
  const body = parserInput(raw);
  return bodyImageRawUrl(body, prepareBody(body));
}
function markdownTextSpan(body, pos) {
  let end = pos;
  while (end < body.length && !/[\s<[]/.test(body[end])) end++;
  return body.slice(pos, end);
}
function loneSurrogateAt(text3) {
  for (let i2 = 0; i2 < text3.length; i2++) {
    const c = text3.charCodeAt(i2);
    if (c >= 55296 && c <= 56319) {
      const next = text3.charCodeAt(i2 + 1);
      if (next >= 56320 && next <= 57343) {
        i2++;
        continue;
      }
      return i2;
    }
    if (c >= 56320 && c <= 57343) return i2;
  }
  return -1;
}
function definitionDestinationAt(body, pos) {
  let k = pos - 1;
  const skipBlanks = () => {
    while (k >= 0 && (body[k] === " " || body[k] === "	")) k--;
  };
  skipBlanks();
  if (body[k] === "\n") {
    k--;
    skipBlanks();
  }
  return k >= 1 && body[k] === ":" && body[k - 1] === "]";
}
function strayHashBefore(body, pos) {
  const line = decodeCompleteReferences(body.slice(body.lastIndexOf("\n", pos - 1) + 1, pos).replace(/^ {0,3}#{1,6}(?=[ \t])/, ""));
  for (let i2 = line.indexOf("#"); i2 !== -1; i2 = line.indexOf("#", i2 + 1)) {
    const prev = line[i2 - 1];
    const next = line[i2 + 1];
    if (prev !== void 0 && autolinkWordChar(prev)) continue;
    if (next !== void 0 && (autolinkWordChar(next) || next === "_")) continue;
    return true;
  }
  return false;
}
function bodyImageRawUrl(body, prepared) {
  const candidate = findFirstImageCandidate(prepared).candidate;
  if (!candidate) return null;
  const poster = findFirstVideoPoster(prepared);
  if (poster && poster.pos < candidate.pos) return null;
  const source = candidateSource(body, candidate);
  if (source === null) return null;
  const url = decodeDomImageSrc(source);
  if (url.length > MAX_PROXIED_URL_LENGTH) return null;
  if (onProxy(source.trim()) && url !== source.trim()) return null;
  return candidate.destination && CONTROL_CHAR_RE.test(url) ? null : url;
}
function candidateSource(body, candidate) {
  if (candidate.html) return decodeAttributeEntities(candidate.url);
  const ampEscapes2 = !hasAmpSentinel(body);
  if (candidate.destination) return rawBodySource(candidate.url, true, ampEscapes2);
  if (markLines(asciiLower(codeBlanked(body))).block[candidate.pos]) return htmlTextImageUrl(body, candidate.pos);
  const after = body.slice(candidate.pos + candidate.url.length, candidate.pos + candidate.url.length + 4);
  if (after.startsWith(";") && /&#?[a-z\d]+$/i.test(candidate.url)) return null;
  const loneAt = loneSurrogateAt(candidate.url);
  const token = loneAt === -1 ? candidate.url : candidate.url.slice(0, loneAt);
  const tokenUrl = () => {
    const url2 = withoutTrailingPunctuation(token, loneAt === -1 ? after : "");
    return imageUrlEnd(url2) === -1 ? null : rawBodySource(url2, false, ampEscapes2);
  };
  if (body[candidate.pos - 1] === "<" && after.startsWith(">")) {
    return loneAt !== -1 || token.includes("&") ? null : token;
  }
  if (/^<\/a[\s>]/i.test(after) || definitionDestinationAt(body, candidate.pos)) return tokenUrl();
  const raw = markdownTextSpan(body, candidate.pos);
  let span = decodeCompleteReferences(raw.replace(/\\&/g, "&amp;"));
  span = withoutLoneSurrogates(span);
  let k = candidate.pos - 1;
  while (k >= 0 && (body[k] === " " || body[k] === "	")) k--;
  const before = k < 0 ? "\n" : body[k];
  const plain = (k === candidate.pos - 1 ? before === "\n" || before === "(" : before !== "@") && !strayHashBefore(body, candidate.pos);
  if (!/[()]/.test(span) || /[*~_|^]|==|\+\+/.test(span) || !plain) return tokenUrl();
  const url = span.slice(0, autolinkUrlEnd(span));
  return imageUrlEnd(url) === -1 ? null : url;
}
function codeBlanked(body) {
  return blankMatches(blankMatches(blankMatches(body, BACKTICK_FENCE_RE), TILDE_FENCE_RE), INLINE_CODE_RE);
}
function stripCodeRegions(body) {
  let text3 = blankMatches(body, BACKTICK_FENCE_RE);
  text3 = blankMatches(text3, TILDE_FENCE_RE);
  text3 = blankMatches(text3, INLINE_CODE_RE);
  return stripHiddenRegions(text3);
}
function blankUnequalAnchors(cleaned, textContent) {
  const lower = asciiLower(cleaned);
  const budget = { left: cleaned.length * 4 + 1024 };
  const parts = [];
  let from = 0;
  let at = findTag(lower, "<a", 0, OPEN_TAG_NAME_END);
  while (at !== -1) {
    const gt = findOpenTagEnd(lower, at, budget);
    if (Number.isNaN(gt) || gt === -1 || hasGluedAttribute(cleaned.slice(at, gt))) {
      at = findTag(lower, "<a", at + 2, OPEN_TAG_NAME_END);
      continue;
    }
    const closeAt = findTag(lower, "</a", gt + 1, CLOSE_TAG_NAME_END);
    const innerEnd = closeAt === -1 ? cleaned.length : closeAt;
    let spanEnd = cleaned.length;
    if (closeAt !== -1) {
      const closeGt = lower.indexOf(">", closeAt + 3);
      spanEnd = closeGt === -1 ? cleaned.length : closeGt + 1;
    }
    const hrefMatch = HREF_ATTR_RE.exec(cleaned.slice(at, gt));
    const href = hrefMatch ? hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? "" : "";
    const inner = cleaned.slice(gt + 1, innerEnd);
    let text3;
    if (textContent) {
      text3 = stripHtmlTags(inner);
    } else {
      const firstTag = inner.search(/<[A-Za-z/!]/);
      text3 = firstTag === -1 ? inner : inner.slice(0, firstTag);
    }
    if (!href || decodeEntities(text3.trim()) !== decodeEntities(href.trim())) {
      parts.push(cleaned.slice(from, at), blankChars(cleaned.slice(at, spanEnd)));
      from = spanEnd;
    }
    at = spanEnd >= cleaned.length ? -1 : findTag(lower, "<a", spanEnd, OPEN_TAG_NAME_END);
  }
  if (parts.length === 0) return cleaned;
  parts.push(cleaned.slice(from));
  return parts.join("");
}
var EMPTY_SCAN = { text: "", inTag: new Uint8Array(0) };
function prepareBody(body) {
  const cleaned = body ? stripCodeRegions(body) : "";
  if (!cleaned) return { source: body, cleaned, image: EMPTY_SCAN, video: EMPTY_SCAN };
  const imageText = blankUnequalAnchors(cleaned, false);
  const videoText = blankUnequalAnchors(cleaned, true);
  return {
    source: body,
    cleaned,
    image: { text: imageText, inTag: markInsideTags(imageText) },
    video: { text: videoText, inTag: markInsideTags(videoText) }
  };
}
function findFirstVideoPoster(prepared) {
  const { cleaned } = prepared;
  if (!cleaned) return null;
  let best = null;
  for (const hit of standaloneMatches(prepared.video, youtubeIdOf)) {
    best = { url: hit.url, pos: hit.pos };
    break;
  }
  for (const m of regexMatches(cleaned, MD_LINK_RE)) {
    const idx = m.index ?? 0;
    if (idx > 0 && cleaned[idx - 1] === "!") continue;
    if (best && idx >= best.pos) break;
    const href = m[2];
    if (href && m[1].trim() === href) {
      const id = youtubeIdOf(href);
      if (id) {
        best = { url: id, pos: idx };
        break;
      }
    }
  }
  if (!best) return null;
  return {
    url: `https://img.youtube.com/vi/${best.url.split("?")[0]}/hqdefault.jpg`,
    pos: best.pos,
    uncertain: !posterShown(prepared, best.pos)
  };
}
function posterShown(prepared, pos) {
  const token = /^https?:\/\/[^\s<>"'`]+/i.exec(prepared.source.slice(pos, pos + 2100));
  const candidate = token ? { url: token[0], pos } : { url: "", pos};
  const { cleaned, source } = prepared;
  if (token && labelCloseBefore(cleaned, pos) !== -1) return false;
  let lineEnd = source.indexOf("\n", pos);
  if (lineEnd === -1) lineEnd = source.length;
  if (markLines(asciiLower(codeBlanked(source))).block[pos] && /!\[|<img\b/i.test(source.slice(pos, lineEnd))) return false;
  return bareShown(prepared, candidate) && !unreadBefore(prepared, knownLabelCloses(cleaned).closes, pos);
}
var LOOSE_URL_RE = /https?:\/\/[^\s<>"'`]+/gi;
var HIDING_TAG_RE = /<(\/?)(iframe|head|script|style|textarea|title|noscript|template|object|svg|select)\b/g;
var FENCE_LINE_RE = /^[ \t>*+\-\d.)]*(`{3,}|~{3,})/;
var SPACES_RE2 = /^ *$/;
function nextFenceState(state, line) {
  if (state === "unknown") return state;
  const m = FENCE_LINE_RE.exec(line);
  if (!m) return state;
  const prefix = m[0].slice(0, -m[1].length);
  if (state === null) {
    if (line.slice(m[0].length).includes("`")) return "unknown";
    return { run: m[1], prefix };
  }
  if (m[1][0] !== state.run[0] || m[1].length < state.run.length || line.slice(m[0].length).trim()) return state;
  if (prefix === state.prefix) return null;
  if (!state.prefix && SPACES_RE2.test(prefix)) return prefix.length <= 3 ? null : state;
  return "unknown";
}
function fenceOpen(source, pos) {
  const eol = source.indexOf("\n", pos);
  let state = null;
  for (const line of source.slice(0, eol === -1 ? source.length : eol).split("\n")) state = nextFenceState(state, line);
  return state !== null;
}
function unreadBefore(prepared, closes, pos) {
  const { source, cleaned } = prepared;
  const scan = prepared.image;
  const prefix = cleaned.slice(0, pos);
  const lowerPrefix = asciiLower(prefix);
  if (/<img\b/.test(lowerPrefix)) return true;
  if (fenceOpen(source, pos)) return true;
  let open = 0;
  for (const m of regexMatches(lowerPrefix, HIDING_TAG_RE)) open += m[1] ? -1 : 1;
  if (open > 0) return true;
  if (lowerPrefix.lastIndexOf("<?") > lowerPrefix.lastIndexOf("?>")) return true;
  const lastAnchorClose = lowerPrefix.lastIndexOf("</a");
  const nested = nestedAnchors(lowerPrefix);
  let tagMarks = null;
  let tagOpen = null;
  for (const m of regexMatches(source, LOOSE_URL_RE)) {
    const idx = m.index ?? 0;
    if (idx >= pos) break;
    if (imageUrlEnd(m[0]) === -1) continue;
    if (scan.text.slice(idx, idx + 4).toLowerCase() !== "http" && cleaned.slice(idx, idx + 4).toLowerCase() === "http" && lastAnchorClose >= idx && !nested) {
      continue;
    }
    if (!tagMarks || !tagOpen) {
      tagMarks = markInsideTags(prefix);
      tagOpen = new Int32Array(prefix.length);
      let lt = -1;
      let nl = -1;
      for (let i2 = 0; i2 < prefix.length; i2++) {
        if (prefix[i2] === "<") lt = i2;
        if (prefix[i2] === "\n") nl = i2;
        tagOpen[i2] = lt > nl ? lt : -1;
      }
    }
    if (tagMarks[idx] && tagOpen[idx] !== -1) continue;
    const close = labelCloseBefore(cleaned, idx);
    if (close !== -1 && closes.has(close)) continue;
    return true;
  }
  return false;
}
function inTextContext(text3) {
  if (text3.includes("]:")) return true;
  let inDestination = false;
  for (let i2 = 0; i2 < text3.length; i2++) {
    const c = text3[i2];
    if (c === "]" && text3[i2 + 1] === "(") {
      inDestination = true;
      i2++;
    } else if (inDestination) {
      if (c === ")") inDestination = false;
      else if (/\s/.test(c) && /["'(]/.test(text3[i2 + 1] ?? "")) return true;
    }
  }
  return inDestination;
}
function mdImageShown(prepared, pos) {
  if (prepared.image.inTag[pos]) return false;
  const text3 = prepared.cleaned;
  const blank = text3.lastIndexOf("\n\n", pos);
  return !inTextContext(text3.slice(blank === -1 ? 0 : blank, pos));
}
function inlineBacktick(source, from, to) {
  let state = null;
  let at = 0;
  for (const line of source.slice(0, to).split("\n")) {
    const before = state;
    state = nextFenceState(state, line);
    const lineStart = at;
    at += line.length + 1;
    if (lineStart < from) continue;
    if (before !== null || state !== null) continue;
    if (line.includes("`")) return true;
  }
  return false;
}
var URL_SYNTAX_RE = /[`|^]|\+\+|==|~~/;
function markdownBracketAt(source, at) {
  const head = source.slice(at, at + 2200);
  if (/^\[(?:[^[\]\n]|\[[^[\]\n]{0,100}\]){0,100}\]\([^\s()<>]*\)/.test(head)) return true;
  const m = /^\[([^[\]\n]{1,100})\](?:\[([^[\]\n]{0,100})\])?/.exec(head);
  if (!m) return false;
  const label = (m[2] ? m[2] : m[1]).trim();
  if (!label) return false;
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const def = new RegExp(`(?:^|\\n[ \\t]*\\n)( {0,3}\\[${escaped}\\]:[ \\t]*\\S+[ \\t]*)(?:\\n|$)`, "i").exec(source);
  if (!def) return false;
  return !fenceOpen(source, def.index);
}
var rawTagMarks = /* @__PURE__ */ new WeakMap();
function rawTagsOf(prepared) {
  let marks = rawTagMarks.get(prepared);
  if (!marks) {
    marks = markInsideTags(prepared.cleaned);
    rawTagMarks.set(prepared, marks);
  }
  return marks;
}
function nestedAnchors(lower) {
  let depth = 0;
  for (const m of regexMatches(lower, /<(\/?)a\b/g)) {
    depth = m[1] ? Math.max(0, depth - 1) : depth + 1;
    if (depth > 1) return true;
  }
  return false;
}
function bareShown(prepared, candidate) {
  const { source, cleaned } = prepared;
  const pos = candidate.pos;
  if (prepared.image.inTag[pos] || rawTagsOf(prepared)[pos]) return false;
  let slashes = 0;
  while (source[pos - 1 - slashes] === "\\") slashes++;
  if (slashes % 2 === 1) return false;
  const blank = source.lastIndexOf("\n\n", pos);
  const paraStart = blank === -1 ? 0 : blank + 2;
  const para = source.slice(paraStart, pos);
  if (inTextContext(para)) return false;
  let depth = 0;
  for (let i2 = 0; i2 < para.length; i2++) {
    const c = para[i2];
    if (c === "\\") i2++;
    else if (c === "[") depth++;
    else if (c === "]" && !prepared.image.inTag[paraStart + i2]) depth = Math.max(0, depth - 1);
  }
  if (depth > 0) return false;
  if (inlineBacktick(source, paraStart, pos) || URL_SYNTAX_RE.test(candidate.url)) return false;
  if (source[pos - 1] === "<" && markLines(asciiLower(codeBlanked(source))).block[pos]) return false;
  const lowerPara = asciiLower(cleaned.slice(paraStart, pos));
  if (nestedAnchors(lowerPara)) return false;
  const lt = lowerPara.lastIndexOf("<a");
  if (lt !== -1 && /^<a\b/.test(lowerPara.slice(lt, lt + 3)) && lowerPara.slice(lt).includes("\n")) return false;
  const next = source[pos + candidate.url.length];
  if (next === "'") return false;
  if (next === "[" && !markdownBracketAt(source, pos + candidate.url.length)) return false;
  const closing = /^<\/([a-z][a-z\d]*)/i.exec(source.slice(pos + candidate.url.length, pos + candidate.url.length + 40));
  if (closing) {
    const lt2 = cleaned.lastIndexOf("<", pos);
    const opening = lt2 === -1 ? null : /^<([a-z][a-z\d]*)/i.exec(cleaned.slice(lt2, lt2 + 40));
    if (!opening || opening[1].toLowerCase() !== closing[1].toLowerCase()) return false;
  }
  if (next !== void 0 && "*_~".includes(next) && !para.includes(next)) return false;
  if (candidate.url.endsWith("\\")) return false;
  if (/&amp;(?:[a-z][a-z\d]*|#\d+|#x[\da-f]+);/i.test(candidate.url)) return false;
  const tag = cleaned.lastIndexOf("<", pos);
  if (decodeHtmlText(candidate.url) !== decodeCompleteReferences(candidate.url) && tag !== -1 && /^<a\b/i.test(cleaned.slice(tag, tag + 3))) {
    return false;
  }
  return true;
}
var NONE = { candidate: null, ambiguous: false };
var AMBIGUOUS = { candidate: null, ambiguous: true };
function findFirstImageCandidate(prepared) {
  const { cleaned } = prepared;
  if (!cleaned) return NONE;
  const mdMatch = firstUnescapedImage(cleaned, MD_IMAGE_RE_G);
  const htmlMatch = matchHtmlImage(cleaned, () => rawTagsOf(prepared));
  const mdUrl = mdMatch ? mdMatch[1] !== void 0 || mdMatch[2].includes("\\") ? angleAsPlain(mdMatch[1] ?? mdMatch[2], !hasAmpSentinel(cleaned)) : mdMatch[2] : void 0;
  if (mdMatch) {
    const url = mdUrl;
    if (!url || !SAFE_URL_RE.test(url) || mdMatch[1] === void 0 && url.includes("(") || opensBlockInside(mdMatch[0]) || // An escaped `!` before a link whose text holds a URL (#2181 review).
    escapedAt(cleaned, mdMatch.index) || // A backslash before whitespace escapes nothing in a plain destination.
    mdMatch[2] !== void 0 && /\\[\u0000-\u0020]/.test(mdMatch[2]) || // With a `%` that starts no escape, the render normalises the escaped
    // destination and decodes it once, which only the parser reads exactly
    // (#2179).
    mdMatch[2] !== void 0 && mdMatch[2].includes("\\") && STRAY_PCT_RE.test(mdMatch[2])) {
      return AMBIGUOUS;
    }
  }
  const priorRegion = mdMatch ? cleaned.slice(0, mdMatch.index ?? 0) : cleaned;
  const seen = { dropped: false };
  if (hasUndecidedImage(priorRegion, seen)) {
    return AMBIGUOUS;
  }
  const candidates = [];
  if (mdMatch && mdUrl) candidates.push({ url: mdUrl, pos: mdMatch.index ?? 0, destination: true, md: true });
  const dashSrc = !!htmlMatch && (htmlMatch.dashed || !!htmlMatch.undecided);
  if (dashSrc && !(mdMatch && mdUrl && (mdMatch.index ?? 0) < htmlMatch.index)) {
    return AMBIGUOUS;
  }
  if (htmlMatch && !dashSrc && SAFE_URL_RE.test(htmlMatch.src.trim())) {
    candidates.push({ url: htmlMatch.src, pos: htmlMatch.index, html: true });
  }
  const scan = prepared.image;
  const { closes, untrusted } = knownLabelCloses(cleaned);
  let undecidedAt = -1;
  let range = 0;
  for (const m of regexMatches(scan.text, URL_TOKEN_RE2)) {
    const idx = m.index ?? 0;
    if (scan.inTag[idx]) continue;
    const url = imageToken(m[0]);
    if (url === null) continue;
    while (range < untrusted.length && untrusted[range][1] <= idx) range++;
    if (range < untrusted.length && untrusted[range][0] <= idx) {
      undecidedAt = idx;
      break;
    }
    const close = labelCloseBefore(cleaned, idx);
    if (close !== -1) {
      if (closes.has(close)) continue;
      undecidedAt = idx;
      break;
    }
    if (!isStandalone(scan, idx) || !SAFE_URL_RE.test(url)) continue;
    candidates.push({ url, pos: idx });
    break;
  }
  for (const m of regexMatches(cleaned, MD_LINK_RE)) {
    const idx = m.index ?? 0;
    if (idx > 0 && cleaned[idx - 1] === "!") continue;
    const href = /^<[^<>]*>$/.test(m[2]) ? m[2].slice(1, -1) : m[2];
    if (href && isImageHref(href) && promotesToImage(m[1], href)) {
      candidates.push({ url: href, pos: idx, destination: true });
      break;
    }
  }
  if (undecidedAt !== -1 && candidates.every((c) => undecidedAt < c.pos)) {
    return AMBIGUOUS;
  }
  candidates.sort((a2, b) => a2.pos - b.pos);
  const first = candidates[0];
  if (seen.dropped && !(first?.md && onlyDroppedBefore(prepared.source, first.pos))) {
    return AMBIGUOUS;
  }
  if (!first) return NONE;
  if (unreadBefore(prepared, closes, first.pos)) return AMBIGUOUS;
  if (first.md && !mdImageShown(prepared, first.pos)) return AMBIGUOUS;
  if (!(first.html || first.md) && !bareShown(prepared, first)) return AMBIGUOUS;
  if (!(first.html || first.md)) {
    const lineEnd = prepared.cleaned.indexOf("\n", first.pos);
    const blockLine = markLines(asciiLower(codeBlanked(prepared.source))).block[first.pos];
    if (blockLine && candidates.some((c) => c !== first && (c.html || c.md) && (lineEnd === -1 || c.pos < lineEnd))) {
      return AMBIGUOUS;
    }
  }
  return { candidate: first, ambiguous: false };
}
function fastBodyImage(raw, width, height, format) {
  const body = parserInput(raw);
  const prepared = prepareBody(body);
  const found = findFirstImageCandidate(prepared);
  if (found.ambiguous) {
    return null;
  }
  const first = found.candidate;
  const poster = findFirstVideoPoster(prepared);
  if (poster && (!first || poster.pos < first.pos) && poster.uncertain) return null;
  if (first && (first.html || first.md) && !(poster && poster.pos < first.pos)) {
    const source2 = candidateSource(body, first);
    return source2 === null ? null : proxifySource(source2, width, height, format) || null;
  }
  if (first && !first.destination && loneSurrogateAt(first.url) !== -1 && !(poster && poster.pos < first.pos)) return null;
  if (poster && (!first || poster.pos < first.pos)) {
    return proxifySource(proxifyImageSrc(poster.url, 0, 0, "match"), width, height, format);
  }
  if (!first) return null;
  const source = candidateSource(body, first);
  return source === null ? null : proxifySource(source, width, height, format) || null;
}
function firstMetaUrl(value) {
  if (typeof value === "string" && value.trim().length > 0) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.find((url) => typeof url === "string" && url.trim().length > 0);
  }
  return void 0;
}
function metaCover(meta) {
  const cover = Array.isArray(meta?.image) ? meta?.image[0] : meta?.image;
  return typeof cover === "string" && cover.length > 0 ? cover : void 0;
}
function usableMetaUrl(url) {
  const decoded = url ? decodeImageSrc(url) : "";
  return proxifyImageSrc(decoded) ? decoded : null;
}
function metaFingerprint(jsonMetadata) {
  let meta;
  if (typeof jsonMetadata === "object") {
    meta = jsonMetadata;
  } else {
    try {
      meta = JSON.parse(jsonMetadata);
    } catch {
      meta = null;
    }
  }
  try {
    return JSON.stringify([meta?.thumbnails, meta?.image]);
  } catch {
    return {};
  }
}
function onProxy(src) {
  const base = getProxyBase();
  return src.startsWith(`${base}/p/`) || src.startsWith(`${base}/u/`) || src.startsWith(`${base}/`) && /^\d+x\d+\//.test(src.slice(base.length + 1));
}
function proxifySource(written, width, height, format) {
  const source = written.trim();
  if (!onProxy(source)) return proxifyImageSrc(decodeDomImageSrc(source), width, height, format, { forceProxy: true });
  if (!width && !height) return source;
  const proxied = proxifyImageSrc(decodeDomImageSrc(source), width, height, format);
  return proxied.startsWith(`${getProxyBase()}/p/`) ? proxied : proxifyImageSrc(source, width, height, format);
}
function regexTierImage(raw, width, height, format) {
  const body = parserInput(raw);
  const prepared = prepareBody(body);
  const found = findFirstImageCandidate(prepared).candidate;
  if (!found || !(found.html || found.md)) return null;
  const poster = findFirstVideoPoster(prepared);
  if (poster && poster.pos < found.pos) return null;
  const source = candidateSource(body, found);
  return source === null ? null : proxifySource(source, width, height, format);
}
function getImage(entry, width, height, format, renderFirstImage) {
  let meta;
  if (typeof entry.json_metadata === "object") {
    meta = entry.json_metadata;
  } else {
    try {
      meta = JSON.parse(entry.json_metadata);
    } catch (e) {
      meta = null;
    }
  }
  const thumbnail = firstMetaUrl(meta?.thumbnails);
  if (thumbnail) {
    const proxied = proxifyImageSrc(decodeEntities(thumbnail), width, height, format);
    if (proxied) {
      return proxied;
    }
  }
  const cover = metaCover(meta);
  if (cover) {
    const proxied = proxifyImageSrc(decodeEntities(cover), width, height, format);
    if (proxied) {
      return proxied;
    }
  }
  if (!renderFirstImage) {
    return fastBodyImage(entry.body, width, height, format);
  }
  const fast = regexTierImage(entry.body, width, height, format);
  if (fast) {
    return fast;
  }
  const src = renderFirstImage(entry);
  return src ? proxifySource(src, width, height, format) || src : null;
}
function getEntryCardImageRawUrl(obj) {
  if (typeof obj === "string") {
    return getEntryImageRawUrl(obj);
  }
  let meta;
  if (typeof obj.json_metadata === "object") {
    meta = obj.json_metadata;
  } else {
    try {
      meta = JSON.parse(obj.json_metadata);
    } catch (e) {
      meta = null;
    }
  }
  return usableMetaUrl(firstMetaUrl(meta?.thumbnails)) ?? getEntryImageRawUrl(obj);
}
function metaCoverRawUrl(obj) {
  let meta;
  if (typeof obj.json_metadata === "object") {
    meta = obj.json_metadata;
  } else {
    try {
      meta = JSON.parse(obj.json_metadata);
    } catch (e) {
      meta = null;
    }
  }
  return usableMetaUrl(metaCover(meta));
}
function getEntryLcpImage(obj) {
  const cover = metaCoverRawUrl(obj);
  if (cover) {
    return { url: cover, poster: false };
  }
  const body = parserInput(obj.body);
  const prepared = prepareBody(body);
  const found = findFirstImageCandidate(prepared);
  if (found.ambiguous) {
    return null;
  }
  const poster = findFirstVideoPoster(prepared);
  if (poster && (!found.candidate || poster.pos < found.candidate.pos)) {
    return poster.uncertain ? null : { url: poster.url, poster: true };
  }
  const url = bodyImageRawUrl(body, prepared);
  return url ? { url, poster: false } : null;
}
function getEntryImageRawUrl(obj) {
  if (typeof obj === "string") {
    return firstBodyImageRawUrl(obj);
  }
  return metaCoverRawUrl(obj) ?? firstBodyImageRawUrl(obj.body);
}
function lookupPostImage(obj, width, height, format, renderFirstImage) {
  if (typeof obj === "string") {
    if (!renderFirstImage) {
      return fastBodyImage(obj, width, height, format);
    }
    const fast = regexTierImage(obj, width, height, format);
    if (fast) {
      return fast;
    }
    const src = renderFirstImage(obj);
    return src ? proxifySource(src, width, height, format) || src : null;
  }
  const key = `${makeEntryCacheKey(obj)}-${width}x${height}-${format}${renderFirstImage ? "" : "-fast"}`;
  const meta = metaFingerprint(obj.json_metadata);
  const item = entryMemoGet(key, obj.body, meta);
  if (item !== MEMO_MISS) {
    return item;
  }
  const res = getImage(obj, width, height, format, renderFirstImage);
  entryMemoSet(key, obj.body, meta, res);
  return res;
}
function getEntryCardImage(obj, width = 0, height = 0, format = "match") {
  return lookupPostImage(obj, width, height, format, null);
}

// src/catch-post-image.ts
function firstRenderedImageSrc(obj) {
  const doc = createDoc(markdown2Html(obj));
  if (!doc) {
    return null;
  }
  const imgEls = doc.getElementsByTagName("img");
  for (let i2 = 0; i2 < imgEls.length; i2++) {
    const src = imgEls[i2].getAttribute("src");
    if (src) return src;
  }
  return null;
}
function catchPostImage(obj, width = 0, height = 0, format = "match", options = {}) {
  return lookupPostImage(obj, width, height, format, options.fast === true ? null : firstRenderedImageSrc);
}

// src/post-body-text.ts
var ESCAPED2 = /\\([\\`*_{}[\]()#+\-.!>~|])/g;
var ESCAPE_SLOT = /\uE000(\d+)\uE001/g;
function markdownToText(source) {
  const escaped = [];
  const md = /[\uE000\uE001]/.test(source) ? source : source.replace(ESCAPED2, (_m, c) => `\uE000${escaped.push(c) - 1}\uE001`);
  return md.replace(/\r\n?/g, "\n").replace(/^ {0,3}(?:```|~~~)[^\n]*$/gm, "").replace(/^ {0,3}\[[^\]\n]+\]:[ \t]*\S[^\n]*$/gm, "").replace(/!\[[^[\]\n]*\]\((?:[^()\n]|\([^()\n]*\))*\)/g, "").replace(/!\[[^[\]\n]*\]\[[^[\]\n]*\]/g, "").replace(/\[([^[\]\n]*)\]\((?:[^()\n]|\([^()\n]*\))*\)/g, "$1").replace(/\[([^[\]\n]*)\]\[[^[\]\n]*\]/g, "$1").replace(/<((?:https?|ftp):\/\/[^<>\s]+)>/gi, "$1").replace(/^[ \t]*(?:>[ \t]?)+/gm, "").replace(/^[ \t]*#{1,6}(?:[ \t]+|$)/gm, "").replace(/^[ \t]*(?:[-*_][ \t]*){3,}$/gm, "").replace(/^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+/gm, "").replace(/^[ \t]*(?:[-*_][ \t]*){3,}$/gm, "").replace(/^[ \t]*=+[ \t]*$/gm, "").replace(/^[ \t|:-]+$/gm, (row) => row.includes("---") || /^[ \t]*\|/.test(row) && row.includes("-") ? "" : row).replace(/^[ \t]*\|[^\n]*$/gm, (row) => row.replace(/\|/g, " ")).replace(/(^|[^\w*_~])(?:[*_]{1,3}|~~)(?=[^\s*_~])/gm, "$1").replace(/([^\s*_~])(?:[*_]{1,3}|~~)(?=$|[^\w*_~])/gm, "$1").replace(/`+/g, "").replace(ESCAPE_SLOT, (_m, i2) => escaped[Number(i2)] ?? "");
}
function stripTags(text3) {
  let out = "";
  let at = 0;
  for (; ; ) {
    const open = text3.indexOf("<!--", at);
    if (open === -1) {
      out += text3.slice(at);
      break;
    }
    out += text3.slice(at, open);
    const close = text3.indexOf("-->", open + 4);
    if (close === -1) break;
    at = close + 3;
  }
  return dropTags(out);
}
var isLetter2 = (c) => c >= "a" && c <= "z" || c >= "A" && c <= "Z";
function dropTags(text3) {
  const out = [];
  const lastGt = text3.lastIndexOf(">");
  let i2 = 0;
  while (i2 < text3.length) {
    const c = text3[i2];
    if (c !== "<") {
      if (isLetter2(c) || c === "/" || c === "!") {
        while (out[out.length - 1] === "<") out.pop();
      }
      out.push(c);
      i2++;
      continue;
    }
    const next = text3[i2 + 1] ?? "";
    const opensTag = isLetter2(next) || next === "/" && isLetter2(text3[i2 + 2] ?? "");
    if (opensTag && i2 > lastGt) {
      out.push("&lt;");
      i2++;
      continue;
    }
    if (opensTag) {
      let j = i2 + 1;
      while (j < text3.length && text3[j] !== ">" && text3[j] !== "<") j++;
      i2 = text3[j] === ">" ? j + 1 : i2 + 1;
      continue;
    }
    if (i2 > lastGt) {
      out.push("&lt;");
    } else if (next !== "/" && next !== "!") {
      out.push(c);
    }
    i2++;
  }
  return out.join("");
}
var joint = (arr, limit = 200) => {
  let result = "";
  for (let i2 = 0; i2 < arr.length; i2++) {
    if (result) {
      result += " ";
    }
    if (result.length > limit) {
      break;
    }
    if ((result + arr[i2]).length < limit + 10) {
      result += arr[i2];
    } else {
      break;
    }
  }
  return result.trim();
};
function postBodyText(body, length) {
  if (!body) {
    return "";
  }
  const escaped = markdownToText(cleanReply(body)).replace(/&(?!#?[A-Za-z0-9]+;)/g, "&amp;").replace(/"/g, "&quot;");
  let text3 = stripTags(escaped).replace(/\r?\n|\r/g, " ").replace(/(?:https?|ftp):\/\/[\n\S]+/g, "").trim().replace(/[ \t]{2,}|\t/g, " ");
  if (length > 0) {
    text3 = joint(text3.split(" "), length);
  }
  return text3 ? decodeEntities(text3) : text3;
}
function getPostBodyText(obj, length = 200) {
  if (typeof obj === "string") {
    return postBodyText(obj, length);
  }
  const key = `${makeEntryCacheKey(obj)}-text-${length}`;
  const item = entryMemoGet(key, obj.body);
  if (item !== MEMO_MISS) {
    return item;
  }
  const res = postBodyText(obj.body, length);
  entryMemoSet(key, obj.body, void 0, res);
  return res;
}

// src/post-body-summary.ts
var summaryRenderer = new Remarkable({
  html: true,
  breaks: true,
  typographer: false
});
summaryRenderer.core.ruler.enable(["abbr"]);
summaryRenderer.block.ruler.enable(["footnote"]);
summaryRenderer.inline.ruler.enable([
  "footnote_inline",
  "ins",
  "mark",
  "sub",
  "sup"
]);
summaryRenderer.use(boundedMarks).use(quotes).use(definitionLists);
var joint2 = (arr, limit = 200) => {
  let result = "";
  if (arr) {
    for (let i2 = 0; i2 < arr.length; i2++) {
      if (result) {
        result += " ";
      }
      if (result.length > limit) {
        break;
      } else {
        if ((result + arr[i2]).length < limit + 10) {
          result += arr[i2];
        } else {
          break;
        }
      }
    }
  }
  return result.trim();
};
function postBodySummary(entryBody, length = 200, platform = "web") {
  if (!entryBody) {
    return "";
  }
  entryBody = cleanReply(entryBody);
  const entities2 = entryBody.match(ENTITY_REGEX);
  const entityPlaceholders = [];
  if (entities2 && platform !== "web") {
    const uniqueEntities = [...new Set(entities2)];
    uniqueEntities.forEach((entity2, index) => {
      const placeholder = `\u200B${index}\u200B`;
      entityPlaceholders.push(entity2);
      entryBody = entryBody.split(entity2).join(placeholder);
    });
  }
  let text3 = "";
  try {
    text3 = summaryRenderer.render(withoutLoneSurrogates(entryBody));
  } catch (err) {
    console.error("[postBodySummary] Failed to render markdown:", {
      error: err instanceof Error ? err.message : String(err),
      entryBodyLength: entryBody?.length || 0,
      platform
    });
    text3 = "";
  }
  if (platform !== "web" && entityPlaceholders.length > 0) {
    entityPlaceholders.forEach((entity2, index) => {
      const placeholder = `\u200B${index}\u200B`;
      text3 = text3.split(placeholder).join(entity2);
    });
  }
  text3 = stripHtmlTags(text3).replace(/\r?\n|\r/g, " ").replace(/(?:https?|ftp):\/\/[\n\S]+/g, "").trim().replace(/ {2,}/g, " ");
  if (length > 0) {
    text3 = joint2(text3.split(" "), length);
  }
  if (text3) {
    text3 = decodeEntities(text3);
  }
  return text3;
}
function getPostBodySummary(obj, length, platform) {
  const normalizedLength = length ?? 200;
  const normalizedPlatform = platform || "web";
  if (typeof obj === "string") {
    return postBodySummary(obj, normalizedLength, normalizedPlatform);
  }
  const key = `${makeEntryCacheKey(obj)}-sum-${normalizedLength}-${normalizedPlatform}`;
  const item = entryMemoGet(key, obj.body);
  if (item !== MEMO_MISS) {
    return item;
  }
  const res = postBodySummary(obj.body, normalizedLength, normalizedPlatform);
  entryMemoSet(key, obj.body, void 0, res);
  return res;
}

// src/three-speak.ts
var SPEAK_PLAYER_HOST = "play.3speak.tv";
var SPEAK_PLAYER_PATHS = /* @__PURE__ */ new Set(["/watch", "/embed"]);
var SPEAK_VIDEO_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,15}\/[A-Za-z0-9_.-]{1,255}$/;
var SPEAK_CDN_PATTERNS = ["3speakcontent", "threespeakvideo", "3speak.tv", "3speak.co"];
function getThreeSpeakVideoId(embedSrc) {
  if (typeof embedSrc !== "string" || !embedSrc) return null;
  let url;
  try {
    url = new URL(embedSrc);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.hostname !== SPEAK_PLAYER_HOST || !SPEAK_PLAYER_PATHS.has(url.pathname)) return null;
  let id = url.searchParams.get("v") ?? "";
  while (id.endsWith("/")) id = id.slice(0, -1);
  return SPEAK_VIDEO_ID.test(id) ? id : null;
}
function pickThreeSpeakThumbnail(images, embedSrc) {
  if (!Array.isArray(images)) return void 0;
  const candidates = images.filter((img2) => typeof img2 === "string").map((img2) => img2.trim()).filter((img2) => /^https?:\/\//i.test(img2));
  if (!candidates.length) return void 0;
  const permlink = (getThreeSpeakVideoId(embedSrc) ?? "").split("/")[1] ?? "";
  if (permlink) {
    const named = candidates.find((img2) => img2.includes(permlink));
    if (named) return named;
  }
  return candidates.find((img2) => SPEAK_CDN_PATTERNS.some((pattern) => img2.includes(pattern))) ?? candidates[0];
}
function getThreeSpeakWatchApiUrl(videoId) {
  return `https://${SPEAK_PLAYER_HOST}/api/watch?v=${encodeURIComponent(videoId)}&info=true`;
}
function readThreeSpeakThumbnail(answer) {
  if (answer === null || typeof answer !== "object") return null;
  const thumbnail = answer.thumbnail;
  if (typeof thumbnail !== "string") return null;
  const value = thumbnail.trim();
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname !== "" ? url.href : null;
  } catch {
    return null;
  }
}

exports.IMAGE_SIZES = IMAGE_SIZES;
exports.SECTION_LIST = SECTION_LIST;
exports.bodyImageSources = bodyImageSources;
exports.buildPictureSources = buildPictureSources;
exports.buildSrcSet = buildSrcSet;
exports.buildSrcSetForFormat = buildSrcSetForFormat;
exports.catchPostImage = catchPostImage;
exports.getEntryCardImage = getEntryCardImage;
exports.getEntryCardImageRawUrl = getEntryCardImageRawUrl;
exports.getEntryImageRawUrl = getEntryImageRawUrl;
exports.getEntryLcpImage = getEntryLcpImage;
exports.getPostBodyText = getPostBodyText;
exports.getThreeSpeakVideoId = getThreeSpeakVideoId;
exports.getThreeSpeakWatchApiUrl = getThreeSpeakWatchApiUrl;
exports.isAllowedEmbedSrc = isAllowedEmbedSrc;
exports.isLegacySizedProxyUrl = isLegacySizedProxyUrl;
exports.isPictureEligibleRawUrl = isPictureEligibleRawUrl;
exports.isValidPermlink = isValidPermlink;
exports.pickThreeSpeakThumbnail = pickThreeSpeakThumbnail;
exports.postBodySummary = getPostBodySummary;
exports.proxifyImageSrc = proxifyImageSrc;
exports.readThreeSpeakThumbnail = readThreeSpeakThumbnail;
exports.renderPostBody = markdown2Html;
exports.setCacheSize = setCacheSize;
exports.setProxyBase = setProxyBase;
exports.setSlowRenderThresholdMs = setSlowRenderThresholdMs;
exports.simpleMarkdownToHTML = simpleMarkdownToHTML;
//# sourceMappingURL=index.cjs.map
//# sourceMappingURL=index.cjs.map