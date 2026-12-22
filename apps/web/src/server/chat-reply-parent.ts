interface ParentPost {
  id: string;
  channel_id: string;
  user_id: string;
  root_id?: string;
  message: string;
}

/**
 * The props of a message with its quote filled in from the quoted message.
 *
 * Everyone in the channel sees the quote under the quoted person's name, so
 * only the parent's id is taken from the client. The parent is read as the
 * sender and has to be in the same thread; when it is not, the message goes
 * out without a quote. When it or its author cannot be read, only the id is
 * kept: without it, readers would be shown another message as the quoted one.
 */
export async function resolveReplyProps({
  props,
  channelId,
  rootId,
  read
}: {
  props: Record<string, string> | undefined;
  channelId: string;
  rootId: string | null;
  read: <T>(path: string) => Promise<T>;
}): Promise<{ props: Record<string, string> | undefined; parent?: ParentPost }> {
  const { parent_id, parent_username, parent_message, ...rest } = props ?? {};
  const plain = { props: Object.keys(rest).length ? rest : undefined };
  if (!parent_id || !rootId) return plain;

  try {
    const parent = await read<ParentPost>(`/posts/${encodeURIComponent(parent_id)}`);
    if (parent.channel_id !== channelId || (parent.root_id || parent.id) !== rootId) return plain;

    const author = await read<{ username: string }>(`/users/${encodeURIComponent(parent.user_id)}`).catch(
      () => undefined
    );
    return {
      parent,
      props: {
        ...rest,
        parent_id: parent.id,
        ...(author && { parent_username: author.username, parent_message: parent.message })
      }
    };
  } catch (error) {
    console.warn("MM posts: unable to read the quoted message", { error });
    return { props: { ...rest, parent_id } };
  }
}
