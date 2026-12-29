import {
  AccountProfile,
  BROADCAST_INCLUSION_DELAY_MS,
  getAccountFullQueryOptions,
  invalidateTogether,
  useAccountUpdate,
  type AuthContext,
} from "../../../../index";
import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationOptions,
} from "@tanstack/react-query";
import { EcencyTokenMetadata } from "../types";
import * as R from "remeda";
import { EcencyWalletCurrency } from "../enums";

/**
 * A CHAIN-layer entry (external wallet address). Everything else in
 * `profile.tokens` — Hive-Engine (`ENGINE`) and the basic Hive assets (`HIVE`) —
 * is managed by the wallet token picker, not by the external-wallet screens.
 */
const isChainToken = ({
  type,
  symbol,
}: NonNullable<AccountProfile["tokens"]>[number]) =>
  type === "CHAIN" ||
  Object.values(EcencyWalletCurrency).includes(symbol as any);

function getGroupedChainTokens(
  tokens?: AccountProfile["tokens"],
  defaultShow?: boolean
) {
  if (!tokens) {
    return {};
  }

  return R.pipe(
    tokens,
    R.filter(isChainToken),
    R.map((item) => {
      const meta = {
        ...(item.meta ?? {}),
      } as Record<string, unknown>;

      if (typeof meta.show !== "boolean" && typeof defaultShow === "boolean") {
        meta.show = defaultShow;
      }

      return {
        ...item,
        meta,
      };
    }),
    // Chain tokens are unique by symbol, so indexing by symbol
    // gives a direct lookup map instead of an array-based grouping.
    R.indexBy(
      (item: NonNullable<AccountProfile["tokens"]>[number]) => item.symbol
    )
  );
}

/**
 * Assemble the `profile.tokens` array to broadcast.
 *
 * `profile.tokens` is written wholesale, so whatever this returns IS the user's
 * new on-chain token list — anything omitted is deleted, and since no app other
 * than Ecency writes this field, the deletion is unrecoverable.
 *
 * Which entries survive depends on what the caller manages, inferred from the
 * payload itself:
 *
 * - A payload carrying non-chain entries comes from the wallet token picker,
 *   which owns the COMPLETE list — it always sends the basic Hive assets plus
 *   every selected engine token, and deselecting one means omitting it. Unlisted
 *   entries are therefore dropped, which is what the user asked for.
 * - A CHAIN-only payload comes from the external-wallet screens, which know
 *   nothing about engine tokens. Their unlisted entries are carried forward.
 *
 * Inferring rather than taking a flag keeps this fix inside the package (the
 * apps resolve it through the committed dist, so a new public option could not
 * be used by a caller until the next release). It is also safe in the degenerate
 * case: if the picker somehow submits before its token list has loaded, the
 * payload is chain-only and we preserve — the non-destructive outcome.
 *
 * @param storedTokens the account's current on-chain `profile.tokens`
 * @param tokens the caller's payload
 */
export function buildTokensPayload(
  storedTokens: AccountProfile["tokens"],
  tokens: EcencyTokenMetadata[]
): AccountProfile["tokens"] {
  // Its owner can write anything there: an entry that is none is left out.
  const existingTokens = Array.isArray(storedTokens)
    ? storedTokens.filter((token) => token && typeof token === "object")
    : storedTokens;
  // Chain type tokens couldn't be deleted entirely from the profile list,
  //       then visibility should be controlling using meta.show field
  const profileChainTokens = getGroupedChainTokens(existingTokens);

  const payloadTokens =
    (tokens.map(({ currency, type, privateKey, username, ...meta }) => ({
      symbol: currency!,
      type:
        type ??
        (Object.values(EcencyWalletCurrency).includes(currency as any)
          ? "CHAIN"
          : undefined),
      meta,
    })) as AccountProfile["tokens"]) ?? [];

  const payloadChainTokens = getGroupedChainTokens(payloadTokens, true);
  const payloadNonChainTokens = (payloadTokens ?? []).filter(
    (token) => !isChainToken(token)
  );

  const mergedChainTokens = R.pipe(
    profileChainTokens,
    R.mergeDeep(payloadChainTokens),
    R.values()
  );

  // Carry forward the on-chain entries this caller does not manage. Without it,
  // saving external wallet addresses (a CHAIN-only payload) rewrites
  // `profile.tokens` to chain entries alone and silently deletes every
  // Hive-Engine token the user selected.
  const managesNonChainTokens = payloadNonChainTokens.length > 0;
  const payloadSymbols = new Set(
    (payloadTokens ?? []).map(({ symbol }) => symbol)
  );
  const preservedTokens = managesNonChainTokens
    ? []
    : (existingTokens ?? []).filter(
        (token) => !isChainToken(token) && !payloadSymbols.has(token.symbol)
      );

  return [
    ...preservedTokens,
    ...payloadNonChainTokens,
    ...mergedChainTokens,
  ] as AccountProfile["tokens"];
}

/**
 * Saving of token(s) metadata to Hive profile
 * It may contain: external wallets(see EcencyWalletCurrency), Hive tokens arrangement
 *
 * Basically, this mutation is a convenient wrapper for update profile operation
 */
type SaveWalletInformationOptions = Pick<
  UseMutationOptions<unknown, Error, EcencyTokenMetadata[]>,
  "onSuccess" | "onError"
>;

export function useSaveWalletInformationToMetadata(
  username: string,
  auth?: AuthContext,
  options?: SaveWalletInformationOptions
) {
  const queryClient = useQueryClient();

  const { data: accountData } = useQuery(getAccountFullQueryOptions(username));
  const { mutateAsync: updateProfile } = useAccountUpdate(username, auth);

  return useMutation({
    mutationKey: [
      "ecency-wallets",
      "save-wallet-to-metadata",
      accountData?.name,
    ],
    mutationFn: async (tokens: EcencyTokenMetadata[]) => {
      // The whole list is written, so it is made from what the account has now, not from what it had when
      // the page was opened. When that cannot be read nothing is saved.
      const current = await queryClient.fetchQuery({
        ...getAccountFullQueryOptions(username),
        staleTime: 0,
      });
      // A row that came without its profile does not say that there are no tokens.
      const account = current?.posting_json_metadata ? current : (accountData ?? current);
      if (!account) {
        throw new Error("[SDK][Wallets] – no account data to save wallets");
      }

      return updateProfile({
        tokens: buildTokensPayload(account.profile?.tokens, tokens),
      });
    },
    onError: options?.onError,
    onSuccess: (response, vars, context) => {
      (
        options?.onSuccess as
          | ((
              data: unknown,
              variables: EcencyTokenMetadata[],
              context: unknown
            ) => unknown)
          | undefined
      )?.(response, vars, context);
      // The lists of every currency. They are drawn from the portfolio, which only has the tokens the
      // account shows: that is read again when the change is in a block.
      const lists = ["ecency-wallets", "list", username];
      queryClient.invalidateQueries({ queryKey: lists });
      setTimeout(
        () => invalidateTogether(queryClient, [["wallet", "portfolio", "v2", username], lists]),
        BROADCAST_INCLUSION_DELAY_MS
      );
    },
  });
}
