import { describe, expect, it } from "vitest";
import { isHiveNotFoundError, isHivePostDeletedError } from "@/utils/hive-not-found-error";

// Messages as a Hive node returns them (captured from api.hive.blog).
const NOT_FOUND = [
  "Assert Exception:Post ecency/no-such-post does not exist",
  "Assert Exception:Account nosuchaccount does not exist",
  'Assert Exception:[{"nosuchaccount": "account does not exist"}]',
  "Assert Exception:Tag nosuchtag does not exist",
  "Assert Exception:invalid tag `Foo`",
  "Assert Exception:Community hive-14844 does not exist",
  "Assert Exception:given community name is not valid",
  // An account name longer than any account can be (#2000): no such account.
  "Assert Exception:in_len <= sizeof(data): Input too large: `averyveryverylongname` (21) for fixed size string: (16)",
  // Hivemind's answer for an author no account can have (bridge.get_post).
  "Assert Exception:invalid account char",
  "Assert Exception:invalid account name length: `averyveryverylongname`",
  "Assert Exception:invalid account name char `@`"
];

const FAILURES = [
  "HTTP 503 from https://api.example",
  "HTTP 429 Rate Limited",
  "fetch failed",
  "All nodes failed",
  "Unable to parse endpoint data",
  "The operation was aborted due to timeout",
  // Mentions a post but is not the node's not-found assert.
  "Post ecency/x does not exist in local cache"
];

describe("isHiveNotFoundError", () => {
  it.each(NOT_FOUND)("is a not-found answer: %s", (message) => {
    expect(isHiveNotFoundError(new Error(message))).toBe(true);
  });

  it.each(FAILURES)("is not a not-found answer: %s", (message) => {
    expect(isHiveNotFoundError(new Error(message))).toBe(false);
  });

  it("tolerates non-errors", () => {
    expect(isHiveNotFoundError(undefined)).toBe(false);
    expect(isHiveNotFoundError("Assert Exception:Post a/b does not exist")).toBe(false);
    expect(isHiveNotFoundError({})).toBe(false);
  });
});

describe("isHivePostDeletedError", () => {
  // Captured from five public nodes, the same for get_post, get_discussion and get_content.
  const DELETED = Object.assign(new Error("Invalid parameters"), {
    code: -31999,
    data: "Post alice/gone was deleted 1 time(s)"
  });

  it("knows the answer for a post that was there once", () => {
    expect(isHivePostDeletedError(DELETED)).toBe(true);
    expect(isHivePostDeletedError(new Error("Assert Exception:Post alice/gone was deleted 1 time(s)"))).toBe(true);
    // Pages decide on a 404 with this one.
    expect(isHiveNotFoundError(DELETED)).toBe(false);
  });

  it.each([
    [new Error("Assert Exception:Post alice/gone does not exist")],
    [Object.assign(new Error("Invalid parameters"), { data: { code: 10 } })],
    [new Error("Failed to fetch")],
    [undefined],
    ["Post alice/gone was deleted 1 time(s)"]
  ])("is not one: %s", (error) => {
    expect(isHivePostDeletedError(error)).toBe(false);
  });
});
