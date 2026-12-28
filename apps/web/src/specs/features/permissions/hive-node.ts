/** A small Hive node behind `fetch`: real keys, real signature checks, and answers that can get lost. */
import { vi } from "vitest";

type Auth = {
  weight_threshold: number;
  account_auths: [string, number][];
  key_auths: [string, number][];
};

export async function makeHiveNode() {
  const sdk: any = await vi.importActual("@ecency/sdk");
  const wallets: any = await vi.importActual("@ecency/sdk/wallets");
  const keysOf = (user: string, password: string) =>
    wallets.deriveHiveMasterPasswordKeys(user, password);
  const one = (key: string, account_auths: [string, number][] = []): Auth => ({
    weight_threshold: 1,
    account_auths,
    key_auths: [[key, 1]]
  });

  const chain = {
    keysOf,
    accounts: {} as Record<string, any>,
    /** every request body that left the browser */
    sent: [] as string[],
    broadcasts: [] as any[],
    landed: [] as string[],
    offline: false,
    /** what the nodes that are asked still tell, when they have not seen the last block */
    behind: undefined as Record<string, any> | undefined,
    /** ms each account read takes */
    slow: 0,
    /** what the node does with the next broadcasts, in order; default: takes it and answers */
    plan: [] as ((take: () => any) => Promise<Response> | Response)[],
    add(name: string, password: string, over: Record<string, unknown> = {}) {
      const k = keysOf(name, password);
      chain.accounts[name] = {
        name,
        owner: one(k.ownerPubkey),
        active: one(k.activePubkey),
        posting: one(k.postingPubkey, [["ecency.app", 1]]),
        memo_key: k.memoPubkey,
        created: "2020-01-01T00:00:00",
        json_metadata: "",
        posting_json_metadata: "",
        recovery_account: "ecency",
        last_owner_update: "1970-01-01T00:00:00",
        ...over
      };
    }
  };

  const reply = (id: number, body: object) =>
    new Response(JSON.stringify({ jsonrpc: "2.0", id, ...body }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });

  /** hived's part: signature, threshold, then the new authorities */
  const take = (tx: any) => {
    const bare = new sdk.HiveTxTransaction({ transaction: { ...tx, signatures: [] } });
    const { digest, txId } = bare.digest();
    if (chain.landed.includes(txId)) {
      return {
        error: { code: -32003, message: "Assert Exception: Duplicate transaction check failed" }
      };
    }
    const [name, op] = tx.operations[0];
    const account = chain.accounts[op.account];
    const signers = tx.signatures.map((s: string) =>
      sdk.Signature.from(s).getPublicKey(digest).toString()
    );
    const isSignedBy = ({ key_auths, weight_threshold }: Auth) =>
      key_auths.filter(([k]) => signers.includes(k)).reduce((sum, [, weight]) => sum + weight, 0) >=
      weight_threshold;
    // Only a change of the owner keys needs one of them.
    if (
      name !== "account_update" ||
      !(isSignedBy(account.owner) || (!op.owner && isSignedBy(account.active)))
    ) {
      return {
        error: { code: -32003, message: `Assert Exception: Missing Owner Authority ${op.account}` }
      };
    }
    chain.accounts[op.account] = {
      ...account,
      owner: op.owner ?? account.owner,
      active: op.active ?? account.active,
      posting: op.posting ?? account.posting,
      memo_key: op.memo_key,
      last_owner_update: op.owner
        ? new Date().toISOString().slice(0, 19)
        : account.last_owner_update
    };
    chain.landed.push(txId);
    return { result: { id: txId, block_num: 1, trx_num: 1, expired: false } };
  };

  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: { body: string }) => {
      if (chain.offline) throw new TypeError("Failed to fetch");
      chain.sent.push(String(init?.body));
      const { id, method, params } = JSON.parse(init.body);
      if (chain.slow && method === "condenser_api.get_accounts") {
        await new Promise((r) => setTimeout(r, chain.slow));
        if (chain.offline) throw new TypeError("Failed to fetch");
      }
      switch (method) {
        case "condenser_api.get_accounts":
          return reply(id, {
            result: params[0]
              .map((n: string) => (chain.behind ?? chain.accounts)[n])
              .filter(Boolean)
          });
        case "database_api.find_accounts":
          return reply(id, {
            result: {
              accounts: params.accounts.map((n: string) => chain.accounts[n]).filter(Boolean)
            }
          });
        case "bridge.get_profile":
          return reply(id, { result: { reputation: 50, stats: {}, metadata: { profile: {} } } });
        case "condenser_api.get_dynamic_global_properties":
          return reply(id, {
            result: {
              head_block_number: 100000000,
              head_block_id: "05f5e100" + "ab".repeat(16),
              maximum_block_size: 65536
            }
          });
        case "condenser_api.get_block_header":
          return reply(id, { result: { previous: "05f5e0fd" + "cd".repeat(16) } });
        case "transaction_status_api.find_transaction":
          return reply(id, {
            result: {
              status: chain.landed.includes(params.transaction_id)
                ? "within_reversible_block"
                : "unknown"
            }
          });
        case "condenser_api.broadcast_transaction_synchronous": {
          chain.broadcasts.push(params[0]);
          const step = chain.plan.shift();
          const run = () => take(params[0]);
          return step ? step(run) : reply(id, run());
        }
        default:
          return reply(id, { error: { code: -32601, message: "unknown method " + method } });
      }
    })
  );
  return chain;
}
export type HiveNode = Awaited<ReturnType<typeof makeHiveNode>>;
