// An excerpt is the first words of a post, and the patterns below look ahead from
// every opening bracket: both the text they read and how far they look are bounded.
const MAX_SOURCE = 16_000;

/** The start of a long text, up to the end of a line: a cut inside a link would show its markup. */
function opening(text: string): string {
  if (text.length <= MAX_SOURCE) return text;
  const start = text.slice(0, MAX_SOURCE);
  const lineEnd = start.lastIndexOf('\n');
  return lineEnd > MAX_SOURCE / 2 ? start.slice(0, lineEnd) : start;
}

/** Strip markdown/html noise the way an excerpt should read. */
export function excerptOf(body: unknown, max = 200): string {
  if (typeof body !== 'string') return '';
  const text = opening(body)
    .replace(/```[\s\S]*?```/g, ' ')
    // The cut can take a block's closing fence with it.
    .replace(body.length > MAX_SOURCE ? /```[\s\S]*$/ : /$^/, ' ')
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
