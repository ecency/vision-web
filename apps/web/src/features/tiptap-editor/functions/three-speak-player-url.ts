const VIDEO_HOSTS = ["3speak.tv", "www.3speak.tv", "play.3speak.tv"];

/**
 * The player address of a 3Speak video link, or null for any other link. Built
 * from the video's own reference on 3Speak's player host, so nothing else a
 * link holds reaches the frame. The same address a published post plays.
 */
export function threeSpeakPlayerUrl(link: string | null | undefined): string | null {
  let url: URL;
  try {
    url = new URL(link ?? "");
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol) || !VIDEO_HOSTS.includes(url.hostname)) return null;
  const inPath = /^\/embed\/([^/]+\/[^/]+)\/?$/.exec(url.pathname);
  if (!inPath && !/^\/(watch|embed)\/?$/.test(url.pathname)) return null;

  const video = inPath ? inPath[1] : url.searchParams.get("v")?.replace(/\/$/, "");
  if (!video || !/^[a-z0-9.-]+\/[\w-]+$/i.test(video)) return null;
  return `https://play.3speak.tv/watch?v=${video}&mode=iframe`;
}
