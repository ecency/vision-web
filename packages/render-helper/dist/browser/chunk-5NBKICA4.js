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
  const candidates = images.filter((img) => typeof img === "string").map((img) => img.trim()).filter((img) => /^https?:\/\//i.test(img));
  if (!candidates.length) return void 0;
  const permlink = (getThreeSpeakVideoId(embedSrc) ?? "").split("/")[1] ?? "";
  if (permlink) {
    const named = candidates.find((img) => img.includes(permlink));
    if (named) return named;
  }
  return candidates.find((img) => SPEAK_CDN_PATTERNS.some((pattern) => img.includes(pattern))) ?? candidates[0];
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

export { getThreeSpeakVideoId, getThreeSpeakWatchApiUrl, pickThreeSpeakThumbnail, readThreeSpeakThumbnail };
//# sourceMappingURL=chunk-5NBKICA4.js.map
//# sourceMappingURL=chunk-5NBKICA4.js.map