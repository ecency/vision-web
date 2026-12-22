import { afterEach, describe, expect, it, vi } from "vitest";

const { makeCommentOptions } =
  await vi.importActual<typeof import("@/utils/posting")>("@/utils/posting");

const accounts = (names: string[]) => {
  const options = makeCommentOptions(
    "author",
    "p",
    "default",
    names.map((account) => ({ account, weight: 100 }))
  );
  return (options!.extensions as any)[0][1].beneficiaries.map(
    (b: { account: string }) => b.account
  );
};

// The chain compares names byte by byte and refuses a list in any other order.
describe("beneficiary order", () => {
  const localeCompare = String.prototype.localeCompare;
  afterEach(() => {
    String.prototype.localeCompare = localeCompare;
  });

  it.each([
    ["cs", ["hive", "chris"], ["chris", "hive"]],
    ["da", ["abel", "aaron"], ["aaron", "abel"]],
    ["en", ["ab-c", "abb"], ["ab-c", "abb"]],
    ["en", ["a.b", "a-b"], ["a-b", "a.b"]]
  ])("is the chain's in a %s browser", (language, given, expected) => {
    String.prototype.localeCompare = function (that: string) {
      return localeCompare.call(this, that, language);
    };
    expect(accounts(given)).toEqual(expected);
  });
});
