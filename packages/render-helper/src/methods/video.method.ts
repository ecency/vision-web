import { decodeDomImageSrc, trimTrailingSlash } from '../helper'
import { getProxyBase, proxifyImageSrc } from '../proxify-image-src'

/**
 * A player's address in its first usable `<source>`, the form most sites give
 * for copying, moves to the player: `src` on a source is not part of the
 * output, where a source belongs to a picture.
 */
export function mediaSource(el: HTMLElement): void {
  if (isHttpUrl(el.getAttribute('src'))) {
    return
  }
  for (let child = el.firstChild; child; child = child.nextSibling) {
    const src = child.nodeName.toLowerCase() === 'source' ? (child as Element).getAttribute('src') : null
    if (isHttpUrl(src)) {
      el.setAttribute('src', src)
      return
    }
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
