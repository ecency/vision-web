import { serveRecapCard } from "@/features/recap/card-route";

/**
 * The card as `feed.png` or `story.png`. An image extension is what the post composer and
 * other Hive apps look for when they pick a post's thumbnail, so a post led by the card shows
 * it in feeds.
 */
const FILES = { "feed.png": "feed", "story.png": "story" } as const;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ username: string; year: string; file: string }> }
) {
  const { username, year, file } = await params;
  // own keys only: "constructor" or "toString" are found on any object
  const format = Object.hasOwn(FILES, file) ? FILES[file as keyof typeof FILES] : undefined;
  if (!format) {
    return new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
  }
  return serveRecapCard(username, year, format);
}
