import type { Entry } from '@ecency/sdk';

// The author writes json_metadata and nothing checks it on the way here. Only
// text may reach a page: React throws on an object where it expects text, and
// that takes the whole app down, not just the one post.
const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value ? value : undefined;

const field = (value: unknown, name: string): unknown =>
  value && typeof value === 'object'
    ? (value as Record<string, unknown>)[name]
    : undefined;

/** The post's tags, without the community it was posted in. */
export function postTags(entry: Entry): string[] {
  const tags = field(entry.json_metadata, 'tags');
  if (!Array.isArray(tags)) return [];
  return [...new Set(tags.filter(text))].filter((tag) => tag !== entry.community);
}

/** The description the author gave the post. */
export function postDescription(entry: Entry): string | undefined {
  return text(field(entry.json_metadata, 'description'));
}

/** The place of the post, as text or as an object with an address. */
export function postLocation(entry: Entry): string | undefined {
  const location = field(entry.json_metadata, 'location');
  return text(location) ?? text(field(location, 'address'));
}
