/**
 * 3Speak video thumbnails (#2232). A video linked as a bare player address
 * (`https://play.3speak.tv/embed?v=<author>/<permlink>` on its own line) has no
 * image in the body, so the rendered `.markdown-video-link-speak` carries none.
 * The clients look for one: first in the post's `json_metadata.image`
 * (`pickThreeSpeakThumbnail`), then from 3Speak's watch API
 * (`getThreeSpeakWatchApiUrl`, `readThreeSpeakThumbnail`). render-helper only
 * holds the pure rules, so the web and the native port read them alike; the
 * request itself is the client's.
 */

const SPEAK_PLAYER_HOST = 'play.3speak.tv'
const SPEAK_PLAYER_PATHS = new Set(['/watch', '/embed'])
// the account, then the video's permlink: as loose as the ids render-helper writes into data-embed-src (SPEAK_REGEX),
// one slash only, so nothing but an id reaches the API address
const SPEAK_VIDEO_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,15}\/[A-Za-z0-9_.-]{1,255}$/
const SPEAK_CDN_PATTERNS = ['3speakcontent', 'threespeakvideo', '3speak.tv', '3speak.co']

/** `<author>/<permlink>` of a 3Speak player address (`data-embed-src`), or null for anything else. */
export function getThreeSpeakVideoId(embedSrc: string): string | null {
  if (typeof embedSrc !== 'string' || !embedSrc) return null
  let url: URL
  try {
    url = new URL(embedSrc)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.hostname !== SPEAK_PLAYER_HOST || !SPEAK_PLAYER_PATHS.has(url.pathname)) return null
  // a trailing slash is the author's paste (`v=alice/abc/`)
  let id = url.searchParams.get('v') ?? ''
  while (id.endsWith('/')) id = id.slice(0, -1)
  return SPEAK_VIDEO_ID.test(id) ? id : null
}

/**
 * The thumbnail the post's `json_metadata.image` offers for the video at `embedSrc`: an image naming the video's
 * permlink, then one from a 3Speak CDN, then the first image. Absolute http(s) addresses only, trimmed; undefined
 * when there is none. `images` is whatever the author's client wrote, so anything that is not a list is ignored.
 */
export function pickThreeSpeakThumbnail(images: unknown, embedSrc: string): string | undefined {
  if (!Array.isArray(images)) return undefined
  const candidates = images
    .filter((img): img is string => typeof img === 'string')
    .map(img => img.trim())
    .filter(img => /^https?:\/\//i.test(img))
  if (!candidates.length) return undefined

  const permlink = (getThreeSpeakVideoId(embedSrc) ?? '').split('/')[1] ?? ''
  if (permlink) {
    const named = candidates.find(img => img.includes(permlink))
    if (named) return named
  }
  return candidates.find(img => SPEAK_CDN_PATTERNS.some(pattern => img.includes(pattern))) ?? candidates[0]
}

/**
 * 3Speak's watch API for `videoId` (`<author>/<permlink>`), in its info form: the full answer gives an embed video's
 * stored thumbnail as is (`ipfs://...` or a bare CID), the info answer an https address for every video.
 */
export function getThreeSpeakWatchApiUrl(videoId: string): string {
  return `https://${SPEAK_PLAYER_HOST}/api/watch?v=${encodeURIComponent(videoId)}&info=true`
}

/** The thumbnail of a watch API answer: an absolute https address (as the URL parser writes it), else null. */
export function readThreeSpeakThumbnail(answer: unknown): string | null {
  if (answer === null || typeof answer !== 'object') return null
  const thumbnail = (answer as { thumbnail?: unknown }).thumbnail
  if (typeof thumbnail !== 'string') return null
  const value = thumbnail.trim()
  try {
    const url = new URL(value)
    // the parsed form, so what reaches the image proxy is what was checked
    return url.protocol === 'https:' && url.hostname !== '' ? url.href : null
  } catch {
    return null
  }
}
