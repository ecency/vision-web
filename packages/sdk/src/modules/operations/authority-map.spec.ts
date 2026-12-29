import { describe, expect, it } from "vitest";
import {
  OPERATION_AUTHORITY_MAP,
  getOperationAuthority,
  getRequiredAuthority,
  type AuthorityLevel,
} from "./authority-map";

describe("authority map: account recovery operations", () => {
  it("signs request_account_recovery with the recovery account's active key", () => {
    expect(OPERATION_AUTHORITY_MAP.request_account_recovery).toBe("active");
    expect(
      getOperationAuthority([
        "request_account_recovery",
        {
          recovery_account: "ecency",
          account_to_recover: "alice",
          new_owner_authority: { weight_threshold: 1, account_auths: [], key_auths: [] },
          extensions: [],
        },
      ] as any)
    ).toBe("active");
  });

  it("keeps the owner-level recovery operations on owner", () => {
    expect(OPERATION_AUTHORITY_MAP.recover_account).toBe("owner");
    expect(OPERATION_AUTHORITY_MAP.change_recovery_account).toBe("owner");
  });
});

describe("authority map: the key an operation needs", () => {
  const key = { weight_threshold: 1, account_auths: [], key_auths: [] };
  const authority = (name: string, body: object = {}) => getOperationAuthority([name, body] as any);

  it.each([
    "account_create",
    "account_create_with_delegation",
    "custom",
    "escrow_approve",
    "escrow_dispute",
    "escrow_release",
    "escrow_transfer",
    "feed_publish",
    "limit_order_create2",
    "witness_update",
    "witness_set_properties",
  ])("is the active one for %s", (name) => expect(authority(name)).toBe("active"));

  it("is the owner one to give up the right to vote", () => {
    expect(authority("decline_voting_rights")).toBe("owner");
  });

  it("is never the weakest one for an operation that is not known here", () => {
    expect(authority("some_new_operation")).toBe("active");
    expect(getRequiredAuthority([["vote", {}], ["some_new_operation", {}]] as any)).toBe("active");
  });

  it.each<[string, string, object, AuthorityLevel]>([
    ["new owner keys", "account_update", { owner: key, json_metadata: "" }, "owner"],
    ["new active keys", "account_update", { active: key, json_metadata: "" }, "active"],
    ["new owner keys", "account_update2", { owner: key, posting_json_metadata: "{}" }, "owner"],
    ["new posting keys", "account_update2", { posting: key, json_metadata: "" }, "active"],
    ["a new memo key", "account_update2", { memo_key: "STM1", json_metadata: "" }, "active"],
    ["the metadata of the account", "account_update2", { json_metadata: "{}" }, "active"],
    ["a profile", "account_update2", { json_metadata: "", posting_json_metadata: "{}" }, "posting"],
  ])("for %s (%s)", (_what, name, body, expected) => {
    expect(authority(name, { account: "alice", ...body })).toBe(expected);
  });
});
