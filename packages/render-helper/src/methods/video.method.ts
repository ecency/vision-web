import { decodeDomImageSrc, trimTrailingSlash } from '../helper'
import { getProxyBase, proxifyImageSrc } from '../proxify-image-src'

/** What every browser can play, by the type of a source and by the end of its address. */
const COMMON_TYPE = /^\s*(?:video|audio)\/(?:mp4|mpeg|mp3)\b/i
const COMMON_FILE = /^[^?#]*\.(?:mp4|m4v|m4a|mp3)\s*(?:[?#]|$)/i

/**
 * A player's address in a `<source>`, the form most sites give for copying,
 * moves to the player: `src` on a source is not part of the output, where a
 * source belongs to a picture. The browser can not choose between several any
 * more, so it is the first one that every browser plays, else the first one.
 */
export function mediaSource(el: HTMLElement): void {
  if (isHttpUrl(el.getAttribute('src'))) {
    return
  }
  let first: string | undefined
  for (let child = el.firstChild; child; child = child.nextSibling) {
    if (child.nodeName.toLowerCase() !== 'source') {
      continue
    }
    const src = (child as Element).getAttribute('src')
    if (!isHttpUrl(src)) {
      continue
    }
    if (COMMON_TYPE.test((child as Element).getAttribute('type') ?? '') || COMMON_FILE.test(src)) {
      el.setAttribute('src', src)
      return
    }
    first ??= src
  }
  if (first) {
    el.setAttribute('src', first)
  }
}

const isHttpUrl = (value: string | null): value is string => /^\s*https?:\/\//i.test(value ?? '')

/**
 * An author's `<video poster>` loads like an image, so it goes through the
 * image proxy like an `<img>` src: readers never fetch it from the author's
 * host (#1919). A poster the proxy refuses is dropped, and the sanitizer drops
 * any poster that is still off the proxy (the sanitize-only fallback path).
 */
export function video(el: HTMLElement): void {
  const poster = el.getAttribute('poster')
  if (poster === null) {
    return
  }
  // A poster only ever comes from raw HTML, which the parser has already
  // entity-decoded; decoding entities again turned `?x=1&amp;times=2` into
  // `?x=1×=2`. Only percent-encoding is left, decoded as the image path does.
  const decoded = decodeDomImageSrc(poster)
  if (decoded.startsWith(`${trimTrailingSlash(getProxyBase())}/`)) {
    return
  }
  const proxied = /^https?:\/\//i.test(decoded)
    ? proxifyImageSrc(decoded, 0, 0, 'match', { forceProxy: true })
    : ''
  if (proxied) {
    el.setAttribute('poster', proxied)
  } else {
    el.removeAttribute('poster')
  }
}
