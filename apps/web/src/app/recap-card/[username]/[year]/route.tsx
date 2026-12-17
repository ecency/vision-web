import { serveRecapCard } from "@/features/recap/card-route";

/** The first form of the card address (`?format=story`), kept for links already shared. */
export async function GET(request: Request, { params }: { params: Promise<{ username: string; year: string }> }) {
  const { username, year } = await params;
  const format = new URL(request.url).searchParams.get("format") === "story" ? "story" : "feed";
  return serveRecapCard(username, year, format);
}
