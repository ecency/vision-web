// An excerpt is the first words of a post, and the patterns below look ahead from
// every opening bracket, up to the next one: a hostile text would take seconds otherwise.
const MAX_SOURCE = 16_000;

/** The start of a long text, cut before an image, link or tag rather than inside it. */
function opening(text: string): string {
  if (text.length <= MAX_SOURCE) return text;
  const start = text.slice(0, MAX_SOURCE);
  const lineEnd = start.lastIndexOf('\n');
  if (lineEnd > MAX_SOURCE / 2) return start.slice(0, lineEnd);
  const markup = Math.max(start.lastIndexOf('['), start.lastIndexOf('<'));
  return markup > MAX_SOURCE / 2 ? start.slice(0, markup).replace(/[[!]{1,2}$/, '') : start;
}

/** Strip markdown/html noise the way an excerpt should read. */
export function excerptOf(body: unknown, max = 200): string {
  if (typeof body !== 'string') return '';
  const text = opening(body)
    .replace(/```[\s\S]*?```/g, ' ')
    // The cut can take a block's closing fence with it.
    .replace(body.length > MAX_SOURCE ? /```[\s\S]*$/ : /$^/, ' ')
    .replace(/!\[[^[\]]*\]\([^)[]*\)/g, ' ')
    .replace(/\[([^[\]]*)\]\([^)[]*\)/g, '$1')
    .replace(/<[^<>]*>/g, ' ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[`*_>~|]/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}
