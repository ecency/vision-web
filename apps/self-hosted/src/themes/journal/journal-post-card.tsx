import { Link } from '@tanstack/react-router';
import type { Entry } from '@ecency/sdk';
import { catchPostImage, postBodySummary } from '@ecency/render-helper';
import { useMemo } from 'react';
import { postDescription } from '@/features/blog/utils/post-metadata';
import { estimateReadMinutes } from '@/features/blog/utils/read-time';
import { buildSrcSet } from '@ecency/render-helper';
import { useThemeShowsReadTime } from '@/themes/use-theme-components';
import { formatDate, t } from '@/core';

interface Props {
  entry: Entry;
  index?: number;
}

/**
 * A Journal entry: date, large serif title, excerpt and a small side
 * thumbnail when the post carries one, separated by hairline rules. No card
 * chrome and no counters; the entry is the page surface, the way a personal
 * publication reads. Stats and actions live on the post page.
 */
export function JournalPostCard({ entry }: Props) {
  const entryData = entry.original_entry || entry;

  const summary = useMemo(
    () =>
      postDescription(entryData) ||
      postBodySummary(entryData.body, 220),
    [entryData],
  );

  // Resolved and proxied by render-helper exactly like the default card:
  // json_metadata is authored on-chain, so the raw value is untrusted and
  // only a proxy URL (or null) ever reaches the src.
  const imageUrl = useMemo(
    () => catchPostImage(entryData, 400, 300) || null,
    [entryData],
  );

  // Journal declares showsReadTime in its manifest; the hook keeps the
  // Configuration Editor's template preview honest about it.
  const showsReadTime = useThemeShowsReadTime();
  const readTime = useMemo(
    () => (showsReadTime ? estimateReadMinutes(entryData.body) : null),
    [showsReadTime, entryData.body],
  );

  // Same canonical link shape the default card uses: the '@' is part of the
  // post URL and the router leaves it unencoded.
  const postParams = useMemo(
    () => ({ author: `@${entryData.author}`, permlink: entryData.permlink }),
    [entryData.author, entryData.permlink],
  );
  const postSearch = { raw: undefined };

  return (
    <article className="py-8 border-b border-theme last:border-b-0">
      <div className="flex gap-5 items-start">
        <div className="min-w-0 flex-1">
          <p className="text-sm text-theme-muted font-theme-ui mb-2">
            <time dateTime={entryData.created}>
              {formatDate(entryData.created)}
            </time>
            {entryData.community && entryData.community_title && (
              <span> · {entryData.community_title}</span>
            )}
            {readTime !== null && (
              <span>
                {' '}
                · {readTime} {t('minRead')}
              </span>
            )}
          </p>
          <h2 className="heading-theme text-2xl sm:text-3xl leading-[1.2] mb-3">
            <Link
              to="/$author/$permlink"
              params={postParams}
              search={postSearch}
              className="no-underline text-theme-primary hover:opacity-80 transition-theme"
            >
              {entryData.title}
            </Link>
          </h2>
          {summary && (
            <p className="text-theme-secondary leading-relaxed">{summary}</p>
          )}
        </div>
        {/* A quiet side thumbnail, sized like marginalia rather than a hero:
            the whole flex item disappears on the narrowest screens (hiding
            only the img would leave a zero-width item still costing the
            parent's gap), and the size stays a fixed square here rather
            than the shared post-card-image-theme class, whose unlayered
            height token would override the Tailwind size. */}
        {imageUrl && (
          <Link
            to="/$author/$permlink"
            params={postParams}
            search={postSearch}
            className="hidden sm:block shrink-0 mt-1"
            tabIndex={-1}
            aria-hidden="true"
          >
            <img
              src={imageUrl}
              srcSet={imageUrl ? buildSrcSet(imageUrl) || undefined : undefined}
              sizes="112px"
              alt=""
              loading="lazy"
              className="size-28 object-cover rounded-[var(--theme-post-card-image-radius)]"
            />
          </Link>
        )}
      </div>
    </article>
  );
}
