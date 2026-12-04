import {
  getThreeSpeakVideoId,
  getThreeSpeakWatchApiUrl,
  pickThreeSpeakThumbnail,
  proxifyImageSrc,
  readThreeSpeakThumbnail
} from "@ecency/render-helper";

/**
 * Injects a thumbnail image into a 3Speak video embed element if one doesn't
 * already exist, from the post's json_metadata.image (the choice is
 * render-helper's `pickThreeSpeakThumbnail`, shared with the native apps).
 */
export function injectThreeSpeakThumbnail(element: HTMLElement, images?: string[]): void {
  const existing = element.querySelector<HTMLElement>(".video-thumbnail");
  // one from 3Speak's API gives way to metadata that comes later; one from the body or metadata stays
  if (existing && existing.dataset.source !== "api") return;
  const thumbnail = pickThreeSpeakThumbnail(images, element.dataset.embedSrc ?? "");
  if (!thumbnail) return;
  existing?.remove();
  appendThumbnail(element, thumbnail);
}

/**
 * The thumbnail of a 3Speak link: json_metadata.image first, else 3Speak's
 * watch API (#2232: a video linked as a bare player address has no image in the
 * body and often none in the metadata). The answer is added only while the link
 * is still on the page and still has no thumbnail; a failed or empty answer
 * leaves the play button as it was.
 */
export async function loadThreeSpeakThumbnail(element: HTMLElement, images?: string[]): Promise<void> {
  injectThreeSpeakThumbnail(element, images);
  if (element.querySelector(".video-thumbnail")) return;
  const videoId = getThreeSpeakVideoId(element.dataset.embedSrc ?? "");
  if (!videoId) return;
  const thumbnail = await watchThumbnail(videoId);
  if (!thumbnail || !element.isConnected || element.querySelector(".video-thumbnail")) return;
  appendThumbnail(element, thumbnail)?.setAttribute("data-source", "api");
}

// One request per video at a time, shared by every link to it. A thumbnail is kept for the page's life; a failed,
// refused or empty answer is forgotten, so the next showing asks again.
const watchThumbnails = new Map<string, Promise<string | null>>();
const WATCH_TIMEOUT_MS = 8000;

function watchThumbnail(videoId: string): Promise<string | null> {
  let pending = watchThumbnails.get(videoId);
  if (!pending) {
    pending = askWatchApi(videoId).then((thumbnail) => {
      if (!thumbnail) watchThumbnails.delete(videoId);
      return thumbnail;
    });
    watchThumbnails.set(videoId, pending);
  }
  return pending;
}

/** The watch API's thumbnail, null on any failure (never throws). */
async function askWatchApi(videoId: string): Promise<string | null> {
  // Not AbortSignal.timeout: older Safari does not have it (as chat-session.ts).
  const controller = typeof AbortController === "function" ? new AbortController() : undefined;
  const timer = controller ? setTimeout(() => controller.abort(), WATCH_TIMEOUT_MS) : undefined;
  try {
    const response = await fetch(getThreeSpeakWatchApiUrl(videoId), { signal: controller?.signal });
    return response.ok ? readThreeSpeakThumbnail(await response.json()) : null;
  } catch {
    return null;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function appendThumbnail(element: HTMLElement, thumbnail: string): HTMLImageElement | undefined {
  // Like every other image in a post, through the image proxy, never straight from the host.
  const proxied = proxifyImageSrc(thumbnail, 0, 0, "match");
  if (!proxied) return undefined;

  const img = document.createElement("img");
  img.className = "no-replace video-thumbnail";
  img.alt = "";
  img.setAttribute("itemprop", "thumbnailUrl");
  img.src = proxied;

  const playBtn = element.querySelector<HTMLElement>(".markdown-video-play");
  // A thumbnail that arrives after the reader pressed play stays hidden, with the play button or behind the open
  // player (setVideoPlaceholderVisible shows it again when the player is torn down).
  if (playBtn?.style.display === "none" || element.querySelector("iframe.speak-iframe")) img.style.display = "none";
  if (playBtn) {
    element.insertBefore(img, playBtn);
  } else {
    element.appendChild(img);
  }
  return img;
}
