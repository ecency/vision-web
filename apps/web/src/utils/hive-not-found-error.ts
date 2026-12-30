// A Hive node's answer that the thing asked for does not exist. These come back
// as JSON-RPC errors ("Assert Exception:..."), but they are real answers, not an
// upstream failure: a missing post, account, tag or community. Observed shapes:
//   Assert Exception:Post a/b does not exist          (bridge.get_post, get_discussion, get_content)
//   Assert Exception:Account a does not exist         (bridge.get_account_posts)
//   Assert Exception:[{"a": "account does not exist"}] (bridge.get_profile)
//   Assert Exception:Tag t does not exist             (bridge.get_ranked_posts)
//   Assert Exception:invalid tag `Foo`                (a tag that breaks the format rules)
//   Assert Exception:Community c does not exist       (bridge.get_community)
//   Assert Exception:given community name is not valid (same)
//   Assert Exception:in_len <= sizeof(data): Input too large: `name` (21) for fixed size string: (16)
//                                                      (an account name longer than any account can be)
//   Assert Exception:invalid account char             (bridge.get_post, an author no account can have)
//   Assert Exception:invalid account name length: `a` (same, length)
//   Assert Exception:invalid account name char `@`    (same, a character)
const NOT_FOUND_ASSERTS = [
  /Assert Exception:.*\b(Post|Account|Category|Tag|Community)\b.*does not exist/i,
  /Assert Exception:\s*invalid (tag|category)/i,
  /Assert Exception:\s*given community name is not valid/i,
  /Assert Exception:\s*in_len <= sizeof\(data\): Input too large/i,
  /Assert Exception:\s*invalid account (name )?(char|length)/i
];

export function isHiveNotFoundError(e: unknown): boolean {
  if (!e || typeof e !== "object") return false;
  const msg = String((e as { message?: unknown }).message ?? "");
  return NOT_FOUND_ASSERTS.some((pattern) => pattern.test(msg));
}

/**
 * A node's answer that a post was there once and was deleted. Kept apart from
 * isHiveNotFoundError, which pages use to decide on a 404. The reason is in `data`:
 *   { code: -31999, message: "Invalid parameters", data: "Post a/b was deleted 1 time(s)" }
 */
export function isHivePostDeletedError(e: unknown): boolean {
  const { message, data } = (e ?? {}) as { message?: unknown; data?: unknown };
  return [message, data].some((text) => /\bPost \S+ was deleted\b/i.test(String(text ?? "")));
}
