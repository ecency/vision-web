// An excerpt is the first words of a post, and the patterns below look ahead from
// every opening bracket: both the text they read and how far they look are bounded.
const MAX_SOURCE = 16_000;

/** Strip markdown/html noise the way an excerpt should read. */
export function excerptOf(body: unknown, max = 200): string {
  if (typeof body !== 'string') return '';
  const text = body
    .slice(0, MAX_SOURCE)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]{0,1000}\]\([^)]{0,1000}\)/g, ' ')
    .replace(/\[([^\]]{0,1000})\]\([^)]{0,1000}\)/g, '$1')
    .replace(/<[^>]{0,1000}>/g, ' ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[`*_>~|]/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}
