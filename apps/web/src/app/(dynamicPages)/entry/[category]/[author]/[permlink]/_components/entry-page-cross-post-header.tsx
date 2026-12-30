import { Entry } from "@/entities";
import { ProfileLink, TagLink, TimeLabel, UserAvatar } from "@/features/shared";
import { IntentLink } from "@/features/shared/intent-link";
import { accountReputation, makeEntryPath } from "@/utils";
import { crossPostMessage } from "@/utils/cross-post";
import { renderPostBody } from "@ecency/render-helper";
import i18next from "i18next";
import { EntryPageCrossPostMessage } from "./entry-page-cross-post-message";

interface Props {
  entry: Entry;
  /** The post that `entry` points at, which the page shows. */
  original: Entry;
}

/** Above the original: who shared it, where, when and with which words. */
export function EntryPageCrossPostHeader({ entry, original }: Props) {
  const message = renderMessage(entry);

  return (
    <div className="cross-post-banner bg-gray-100 dark:bg-gray-800 rounded-xl p-3 md:p-4 mb-2 md:mb-4 flex flex-col gap-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          {i18next.t("entry.cross-post-by")}
          <ProfileLink username={entry.author}>
            <span className="flex items-center gap-1 notranslate">
              <UserAvatar username={entry.author} size="small" />
              {`@${entry.author}`}
            </span>
          </ProfileLink>
          <span className="opacity-50">{i18next.t("entry.published")}</span>
          <TagLink tag={entry.category} type="link">
            {entry.community_title || `#${entry.category}`}
          </TagLink>
          <span className="opacity-50">
            <TimeLabel created={entry.created} />
          </span>
        </div>
        <IntentLink
          href={makeEntryPath(original.category, original.author, original.permlink)}
          className="shrink-0 inline-flex items-center justify-center self-start sm:self-auto h-[2rem] px-3 rounded-xl text-sm font-[500] bg-blue-dark-sky hover:bg-blue-dark-sky-hover text-white hover:text-white"
        >
          {i18next.t("entry.browse-original")}
        </IntentLink>
      </div>
      {message && (
        <EntryPageCrossPostMessage entry={entry}>
          <div
            className="markdown-view user-selectable border-t border-[--border-color] pt-3 break-words"
            dangerouslySetInnerHTML={{ __html: message }}
          />
        </EntryPageCrossPostMessage>
      )}
    </div>
  );
}

/**
 * What the cross-poster wrote. A body without the usual sentence is shown
 * whole: nothing on the page may be missing without a word.
 */
function renderMessage({ author, permlink, author_reputation, payout, body }: Entry): string {
  const message = crossPostMessage(body) ?? body;
  if (!message) {
    return "";
  }
  try {
    return renderPostBody(
      message,
      false,
      false,
      "ecency.com",
      { authorReputation: accountReputation(author_reputation), postPayout: payout },
      { idScope: `${author}/${permlink}` }
    );
  } catch {
    // Its raw view and its history still have it, and the original is worth more
    // than an error page (see EntryPageStaticBody for what can throw).
    return "";
  }
}
