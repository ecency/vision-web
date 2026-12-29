import { getPost } from "@ecency/sdk";
import type { QueryClient } from "@tanstack/react-query";
import i18next from "i18next";
import { Entry } from "@/entities";
import { EntryMetadataManagement } from "@/features/entry-management";
import { EcencyEntriesCacheManagement } from "@/core/caches";
import { isTakenDownPost } from "@/core/dmca-posts";
import { isHiveNotFoundError } from "@/utils/hive-not-found-error";
import { correctIsoDate } from "@/utils";
import {
  extractMetaData,
  metaPictures,
  metaStringList,
  parseJsonMetadata,
  withoutEntities
} from "@/utils/posting";

const videos = (body: string): string[] =>
  body.match(/https?:\/\/[a-z.]*3speak\.tv\/embed[?/][^\s"'<>)\]]*/g) ?? [];
const hashtags = (body: string) => body.match(/#[a-zA-Z0-9]+/g)?.map((tag) => tag.slice(1)) ?? [];

/**
 * An edited wave as the chain has it: the edit has to name the same parent and replaces all of
 * the metadata. A row of the waves feed has no parent, and the metadata at hand may be older.
 * One the chain does not show yet, or not with its last edit, was sent from here a moment ago.
 */
export async function readPublishedWave(wave: Entry, username: string) {
  // The form may have been opened before the account was switched. Sent by another account,
  // the text would become a new wave of that one.
  if (wave.author !== username) {
    throw new Error(i18next.t("publish.edit-other-author"));
  }
  const read = await getPost(wave.author, wave.permlink).catch((e) => {
    if (!isHiveNotFoundError(e)) throw e;
  });
  const isBehind = !read || (!!wave.parent_author && wave.updated > read.updated);
  const published = isBehind ? wave : read;
  const isThisWave = published.author === wave.author && published.permlink === wave.permlink;
  // Of a post on the takedown list the notice is at hand, not what its author published.
  const isMasked = isTakenDownPost(wave.author, wave.permlink);
  // Dbuzz publishes root posts. A node names no parent of one: on the chain that is its category.
  // With a title it is no wave: the form does not know the title, so an edit would take it away.
  const isRoot = !isBehind && !published.parent_author && published.depth === 0 && !published.title;
  const parent = isRoot
    ? { parent_author: "", parent_permlink: published.category }
    : { parent_author: published.parent_author, parent_permlink: published.parent_permlink };
  if (!isThisWave || isMasked || !(isRoot || parent.parent_author) || !parent.parent_permlink) {
    throw new Error(i18next.t("g.server-error"));
  }
  return { ...published, ...parent };
}

/** The wave with its new text. Its row may have got votes and replies while the edit was sent. */
export function withEdit<T extends Entry>(
  queryClient: QueryClient,
  wave: T,
  edit: Pick<Entry, "parent_author" | "parent_permlink" | "body" | "json_metadata">
): T {
  const { queryKey } = EcencyEntriesCacheManagement.getEntryQuery(wave);
  return {
    ...wave,
    ...queryClient.getQueryData<Entry>(queryKey),
    ...edit,
    updated: correctIsoDate(new Date().toISOString())
  };
}

/** Of a published wave only what belongs to its old text goes: tags and pictures. */
function metadataOfEdit(published: Entry, raw: string) {
  const before = published.body ?? "";
  // The ratios belong to the old list of pictures.
  const { image, thumbnails, image_ratios, tags, ...rest } =
    parseJsonMetadata(published.json_metadata) ?? {};

  // The picture of a video is in no text, and goes with the video.
  const videosNow = videos(raw);
  const videoGone = videos(before).some((url) => !videosNow.includes(url));
  const [text, textBefore] = [raw, before].map(withoutEntities);
  const pictures = (value: unknown) => {
    const kept = metaPictures(value).filter(
      (url) => text.includes(url) || (!textBefore.includes(url) && !videoGone)
    );
    return kept.length > 0 && kept;
  };
  const [images, thumbs] = [pictures(image), pictures(thumbnails)];

  const oldTags = hashtags(before).map((tag) => tag.toLowerCase());
  const ownTags = metaStringList(tags).filter((tag) => !oldTags.includes(tag.toLowerCase()));

  return {
    ...extractMetaData(raw, {
      ...rest,
      ...(images && { image: images }),
      ...(thumbs && { thumbnails: thumbs })
    }),
    tags: Array.from(new Set([...ownTags, ...hashtags(raw)]))
  };
}

/** The metadata of a new wave, or of an edit of a published one. */
export function waveMetadataBuilder(raw: string, published?: Entry) {
  const builder = EntryMetadataManagement.EntryMetadataManager.shared.builder().default();
  if (!published) {
    return builder.extractFromBody(raw).withTags(hashtags(raw));
  }
  const meta = metadataOfEdit(published, raw);
  return builder
    .extend({ ...published, json_metadata: { ...builder.build(), ...meta } } as Entry)
    .withTags(meta.tags);
}
