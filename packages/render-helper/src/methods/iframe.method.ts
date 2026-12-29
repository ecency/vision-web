import { canonicalEmbedSrc, isAllowedEmbedSrc, ARCH_REGEX, GONE_PLAYER_REGEX, LBRY_REGEX, TRUVVL_REGEX, ODYSEE_REGEX, SKATEHIVE_IPFS_REGEX, SKATEHYPE_EMBED_REGEX, BITCHUTE_REGEX, RUMBLE_REGEX, BRIGHTEON_REGEX, VIMEO_EMBED_REGEX, SPEAK_EMBED_REGEX, SPEAK_AUDIO_EMBED_REGEX, SPOTIFY_EMBED_REGEX, SOUNDCLOUD_EMBED_REGEX, TWITCH_EMBED_REGEX, YOUTUBE_EMBED_REGEX, BRAND_NEW_TUBE_REGEX, LOOM_EMBED_REGEX, AUREAL_EMBED_REGEX } from '../consts'
import { stripQueryString, vimeoEmbedSrc } from '../helper'
import { RenderOptions } from '../types'
import { a } from './a.method'

export function iframe(el: HTMLElement | null, parentDomain: string = 'ecency.com', forApp: boolean = false, renderOptions?: RenderOptions): void {
  if (!el || !el.parentNode) {
    return;
  }
  // Trimmed of ASCII whitespace the way a browser reads a URL attribute, so
  // `src=" https://www.youtube.com/embed/ID"` plays instead of failing the
  // allow list and showing the placeholder.
  const src = trimAsciiWhitespace(el.getAttribute('src') || '');
  if (!src) {
    el.parentNode.removeChild(el);
    return;
  }

  if (GONE_PLAYER_REGEX.test(src)) {
    const link = el.ownerDocument.createElement('a');
    const href = src.replace(/^\/\//, 'https://');
    link.textContent = href;
    link.setAttribute('href', href);
    el.parentNode.replaceChild(link, el);
    a(link, forApp, parentDomain);
    return;
  }

  const supported = applyProvider(el, src, parentDomain, forApp, renderOptions);
  // Skatehive swaps the iframe for a <video>; nothing left to check.
  if (!el.parentNode) {
    return;
  }
  if (supported) {
    // The final sanitizer drops any iframe src that isAllowedEmbedSrc rejects
    // (#1919), so hold every provider branch to the same list here and show
    // the placeholder instead of an empty frame when they disagree.
    // https, and the host spelling the allow list knows.
    const finalSrc = canonicalEmbedSrc(el.getAttribute('src') || '');
    if (isAllowedEmbedSrc(finalSrc)) {
      el.setAttribute('src', finalSrc);
      return;
    }
  }

  const replaceNode = el.ownerDocument.createElement('div');
  replaceNode.setAttribute('class', 'unsupported-iframe');
  replaceNode.textContent = `(Unsupported ${src})`;
  el.parentNode.insertBefore(replaceNode, el);
  el.parentNode.removeChild(el);
}

// Tab, LF, FF, CR and space: what a browser strips from a URL attribute (not
// String.prototype.trim, which also strips NBSP and others a browser keeps).
// Index loops rather than a `[...]+$` regex, which is quadratic on a long run
// of whitespace followed by a non-space.
const isAsciiWhitespace = (c: number): boolean => c === 0x09 || c === 0x0a || c === 0x0c || c === 0x0d || c === 0x20

function trimAsciiWhitespace(value: string): string {
  let start = 0
  let end = value.length
  while (start < end && isAsciiWhitespace(value.charCodeAt(start))) start++
  while (end > start && isAsciiWhitespace(value.charCodeAt(end - 1))) end--
  return value.slice(start, end)
}

// What a pasted YouTube player keeps of its query: the part of the video to
// play, and the playlist. The rest (autoplay, controls, ...) is dropped.
const YOUTUBE_PLAYER_PARAMS: ReadonlyArray<[string, RegExp]> = [
  ['list', /^[\w-]{1,64}$/],
  ['start', /^\d{1,7}$/],
  ['end', /^\d{1,7}$/]
]

function youtubePlayerQuery(src: string): string {
  const params = new URLSearchParams(/\?([^#]*)/.exec(src)?.[1] ?? '')
  const kept = YOUTUBE_PLAYER_PARAMS
    .filter(([name, valid]) => valid.test(params.get(name) ?? ''))
    .map(([name]) => `${name}=${params.get(name)}`)
  return kept.length > 0 ? `?${kept.join('&')}` : ''
}

/** Normalises a known provider's iframe in place. False when no provider matched. */
function applyProvider(el: HTMLElement, src: string, parentDomain: string, forApp: boolean, renderOptions?: RenderOptions): boolean {
  if (!el.parentNode) {
    return false;
  }

  // Youtube
  const ytMatch = src.match(YOUTUBE_EMBED_REGEX);
  if (ytMatch) {
    // strip query string (yt: autoplay=1,controls=0,showinfo=0, etc), but for
    // youtubePlayerQuery's
    const query = youtubePlayerQuery(src);
    let stripped = stripQueryString(src);
    // youtube.com and m.youtube.com serve the same player; pin the host the
    // renderer emits everywhere else (m. is not on the embed allowlist).
    if (!/^(https?:)?\/\/www\./i.test(stripped)) {
      stripped = stripped.replace(/^(https?:)?\/\/(?:m\.)?youtube\.com/i, 'https://www.youtube.com');
    }
    // The route is matched case-insensitively above, but the player and the
    // allow list only know the lower case /embed/.
    stripped = stripped.replace(/^((?:https?:)?\/\/[^/]+)\/embed\//i, '$1/embed/');
    el.setAttribute('src', stripped + query);
    if (ytMatch[2].toLowerCase() === 'shorts') {
      // youtube.com/shorts/<id> refuses to be framed (X-Frame-Options), so
      // point the player at the embed route for the same id. A pasted iframe
      // has no wrapper anchor to carry the Shorts modifier, so mark the iframe
      // itself with the class Truvvl's 9:16 embeds already use.
      const shortId = stripped.match(/\/shorts\/([A-Za-z0-9_-]{11})\/?(?=[?#]|$)/i);
      if (!shortId) {
        // Not a video id, and the /shorts/ page itself cannot be framed.
        return false;
      }
      el.setAttribute('src', `https://www.youtube.com/embed/${shortId[1]}${query}`);
      el.setAttribute('class', 'portrait-embed');
    }
    return true;
  }

  // BitChute: /video/<id> pages and /embed/<id> share the id; frame the embed
  // route, the same URL a.method.ts builds for a pasted link.
  const bcMatch = src.match(BITCHUTE_REGEX);
  if (bcMatch) {
    el.setAttribute('src', `https://www.bitchute.com/embed/${bcMatch[1]}/`);
    return true;
  }

  // Vimeo
  const m = src.match(VIMEO_EMBED_REGEX);
  if (m && m.length === 2) {
    el.setAttribute('src', vimeoEmbedSrc(m[1], src));
    return true;
  }

  // Twitch
  if (src.match(TWITCH_EMBED_REGEX)) {
    // `parent` names the site the player is on, and it plays nowhere else: the
    // author's names the site the code was copied for.
    const [base, query = ''] = src.split('#')[0].split('?');
    const written = query.split('&').filter(Boolean);
    const isParent = (param: string) => /^parent(?:=|$)/i.test(param);
    const at = written.findIndex(isParent);
    const params = written.filter((param, i) => i === at || !isParent(param));
    params[at === -1 ? params.length : at] = `parent=${parentDomain}`;
    // Only add autoplay if not present
    if (!params.some((param) => param.startsWith('autoplay='))) {
      params.push('autoplay=false');
    }
    el.setAttribute('src', `${base}?${params.join('&')}`);
    return true;
  }

  // 3Speak
  if (src.match(SPEAK_EMBED_REGEX)) {
    // Normalize domain to play.3speak.tv for new embed player
    // Use (?:play\.)? to avoid doubling the prefix on already-correct URLs
    let normalizedSrc = src.replace(/(?:play\.)?3speak\.[a-z]+/i, 'play.3speak.tv');

    // Normalize /embed? to /watch? for proper embed endpoint
    normalizedSrc = normalizedSrc.replace(/\/embed\?/, '/watch?');

    // Ensure mode=iframe parameter is present for minimal embed UI
    const hasMode = /[?&]mode=/.test(normalizedSrc);
    if (!hasMode) {
      normalizedSrc = `${normalizedSrc}&mode=iframe`;
    }

    // Waves/thread feeds embed inline (embedVideosDirectly) and must never
    // autoplay: force autoplay=false even when the src already carries
    // autoplay=true. Everywhere else, add autoplay=true only when absent so
    // an author-supplied value is preserved.
    const hasAutoplay = /[?&]autoplay=/.test(normalizedSrc);
    let s: string;
    if (renderOptions?.embedVideosDirectly) {
      s = hasAutoplay
        ? normalizedSrc.replace(/([?&]autoplay=)[^&]*/i, '$1false')
        : `${normalizedSrc}&autoplay=false`;
    } else {
      s = hasAutoplay ? normalizedSrc : `${normalizedSrc}&autoplay=true`;
    }

    // Add mobile layout parameter when rendering for app
    if (forApp && !/[?&]layout=/.test(s)) {
      s = `${s}&layout=mobile`;
    }

    el.setAttribute('src', s);
    el.setAttribute('class', 'speak-iframe');
    return true;
  }

  // 3Speak Audio
  if (src.match(SPEAK_AUDIO_EMBED_REGEX)) {
    let normalizedSrc = src;

    // Ensure iframe=1 parameter for clean embedding
    if (!/[?&]iframe=/.test(normalizedSrc)) {
      normalizedSrc = `${normalizedSrc}&iframe=1`;
    }

    // Default to compact mode if no mode specified
    if (!/[?&]mode=/.test(normalizedSrc)) {
      normalizedSrc = `${normalizedSrc}&mode=compact`;
    }

    el.setAttribute('src', normalizedSrc);
    el.setAttribute('class', 'speak-audio-iframe');
    el.setAttribute('frameborder', '0');
    el.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups');
    return true;
  }

  // Spotify
  if (src.match(SPOTIFY_EMBED_REGEX)) {
    el.setAttribute('src', src);
    el.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups');
    el.setAttribute('frameborder', '0');
    return true;
  }

  // Soundcloud
  if (src.match(SOUNDCLOUD_EMBED_REGEX)) {
    const match = src.match(/url=(.+?)(?:&|$)/); // Handle & or end of string
    if (match && match[1]) {
      const s = `https://w.soundcloud.com/player/?url=${match[1]}&auto_play=false&hide_related=false&show_comments=true&show_user=true&show_reposts=false&visual=true`;
      el.setAttribute('src', s);
    }
    return true; // Always return, even if match fails
  }

  // Truvvl
  if (src.match(TRUVVL_REGEX)) {
    el.setAttribute('src', src);
    el.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups');
    el.setAttribute('frameborder', '0');
    el.setAttribute('class', 'portrait-embed');
    el.setAttribute('allowfullscreen', 'true');
    return true;
  }

  // LBRY.tv
  if (src.match(LBRY_REGEX)) {
    el.setAttribute('src', src);
    el.setAttribute('frameborder', '0');
    return true;
  }

  // ODYSEE
  if (src.match(ODYSEE_REGEX)) {
    el.setAttribute('src', src);
    el.setAttribute('frameborder', '0');
    return true;
  }

  // IPFS Skatehive
  // The skatehive IPFS gateway serves the raw video file directly (content-type
  // video/mp4), so an <iframe src=…> loads a browser *media document*, which
  // Chrome autoplays on load regardless of the `allow` attribute. Render a real
  // <video controls> instead so playback is user-initiated and never autoplays
  // (the sanitizer keeps only src/controls/poster on <video>, so an autoplay
  // attribute could not survive here anyway). Same behaviour in waves and posts.
  if (src.match(SKATEHIVE_IPFS_REGEX)) {
    const video = el.ownerDocument.createElement('video');
    video.setAttribute('src', src);
    video.setAttribute('controls', '');
    el.parentNode.insertBefore(video, el);
    el.parentNode.removeChild(el);
    return true;
  }

  // Skatehype
  if (src.match(SKATEHYPE_EMBED_REGEX)) {
    // Force https:// for http:// and protocol-relative URLs so the embed
    // isn't blocked as mixed content on the https app.
    const normalizedSrc = src.replace(/^(https?:)?\/\//i, 'https://');
    el.setAttribute('src', normalizedSrc);
    el.setAttribute('frameborder', '0');
    el.setAttribute('allowfullscreen', 'true');
    return true;
  }

  // archive.org
  if (src.match(ARCH_REGEX)) {
    el.setAttribute('src', src);
    return true;
  }

  // Rumble
  if (src.match(RUMBLE_REGEX)) {
    el.setAttribute('src', src);
    el.setAttribute('frameborder', '0');
    return true;
  }

  // Brighteon: a page URL frames as the embed route, as a.method.ts builds it.
  const bnMatch = src.match(BRIGHTEON_REGEX);
  if (bnMatch) {
    el.setAttribute('src', `https://www.brighteon.com/embed/${bnMatch[2]}`);
    el.setAttribute('frameborder', '0');
    return true;
  }

  // Brandnew Tube
  if (src.match(BRAND_NEW_TUBE_REGEX)) {
    el.setAttribute('src', src);
    el.setAttribute('frameborder', '0');
    return true;
  }

  // Loom
  if (src.match(LOOM_EMBED_REGEX)) {
    el.setAttribute('src', src);
    el.setAttribute('frameborder', '0');
    return true;
  }

  // Aureal
  if (src.match(AUREAL_EMBED_REGEX)) {
    // Normalize protocol-relative URLs to https://
    const normalizedSrc = src.startsWith('//') ? `https:${src}` : src;
    el.setAttribute('src', normalizedSrc);
    el.setAttribute('frameborder', '0');
    return true;
  }

  return false;
}
