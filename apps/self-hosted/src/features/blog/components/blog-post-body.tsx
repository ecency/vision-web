'use client';

import { renderPostBody } from '@ecency/render-helper';
import type { Entry } from '@ecency/sdk';
import { useMemo } from 'react';

interface Props {
  entry: Entry;
  isRawContent?: boolean;
}

export function BlogPostBody({ entry, isRawContent }: Props) {
  const entryData = entry.original_entry || entry;

  const renderedBody = useMemo(
    // embedVideosDirectly: emit ready-to-play iframes for YouTube/3Speak instead
    // of click-to-play thumbnails. The self-hosted SPA does not run the web app's
    // client-side video enhancers, so without this videos render as inert placeholders.
    // inertAuthorAndTagChips: a blog has no profile or tag routes, so @user and
    // #tag chips render as spans instead of links to nowhere.
    // The host: a Twitch player plays only on the site its address names.
    () =>
      renderPostBody(entryData.body, false, false, window.location.hostname, undefined, {
        embedVideosDirectly: true,
        // externalProfileBase: a profile SECTION link (/@user/wallet and the rest
        // of SECTION_LIST) is emitted as an ordinary link, so it lands on
        // /$author/$permlink here and tries to load a post called "wallet".
        // The route exists, so no route guard sees it, and it is not a chip,
        // so inertAuthorAndTagChips does not either. Real post links stay
        // internal: the blog's own open here, and managed hosting
        // sends the others on to ecency.com.
        externalProfileBase: 'https://ecency.com',
        inertAuthorAndTagChips: true,
      }),
    [entryData.body],
  );

  if (isRawContent) {
    return (
      <div className="mb-6 sm:mb-8">
        <pre className="bg-theme-secondary rounded p-3 sm:p-4 text-xs sm:text-sm font-mono whitespace-pre-wrap break-words overflow-x-auto text-theme-primary">
          {entryData.body}
        </pre>
      </div>
    );
  }

  return (
    <div className="mb-6 sm:mb-8">
      <div
        className="markdown-body text-sm! max-w-none entry-body"
        dangerouslySetInnerHTML={{ __html: renderedBody }}
      />
    </div>
  );
}
