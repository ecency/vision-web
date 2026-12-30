import * as _tanstack_react_query from '@tanstack/react-query';
import { UseMutationOptions } from '@tanstack/react-query';
import { A as AccountProfile, a as AuthContext, H as HiveEngineTokenMetadataResponse, b as AssetOperation } from './get-hive-engine-token-general-info-query-options-C4g0wjAi.js';
export { c as Asset, d as AuthorReward, C as CancelTransferFromSavings, e as ClaimRewardBalance, f as CollateralizedConvert, g as CommentBenefactor, h as CommentPayoutUpdate, i as CommentReward, j as CurationReward, D as DelegateVestingShares, k as DelegatedVestingShare, E as EffectiveCommentVote, F as FillCollateralizedConvertRequest, l as FillConvertRequest, m as FillOrder, n as FillRecurrentTransfers, o as FillVestingWithdraw, G as GeneralAssetInfo, p as GeneralAssetTransaction, q as HIVE_ACCOUNT_OPERATION_GROUPS, r as HIVE_OPERATION_LIST, s as HIVE_OPERATION_NAME_BY_ID, t as HIVE_OPERATION_ORDERS, u as HiveBasedAssetSignType, v as HiveEngineMarketResponse, w as HiveEngineMetric, x as HiveEngineOpenOrder, y as HiveEngineOrderBookEntry, z as HiveEngineToken, B as HiveEngineTokenBalance, I as HiveEngineTokenInfo, J as HiveEngineTokenStatus, K as HiveEngineTransaction, L as HiveMarketMetric, M as HiveOperationFilter, N as HiveOperationFilterKey, O as HiveOperationFilterValue, P as HiveOperationGroup, Q as HiveOperationName, R as HiveTransaction, W as HiveWithdrawRoute, S as Interest, T as LimitOrderCancel, U as LimitOrderCreate, V as NaiMap, X as PointTransaction, Y as PointTransactionType, Z as Points, _ as PointsResponse, $ as ProducerReward, a0 as ProposalPay, a1 as ReceivedVestingShare, a2 as RecurrentTransfers, a3 as ReturnVestingDelegation, a4 as SetWithdrawRoute, a5 as Symbol, a6 as Token, a7 as TokenMetadata, a8 as Transfer, a9 as TransferToSavings, aa as TransferToVesting, ab as UpdateProposalVotes, ac as VoteProxy, ad as WalletOperationPayload, ae as WithdrawVesting, af as formattedNumber, ag as getAccountWalletAssetInfoQueryOptions, ah as getAllHiveEngineTokensQueryOptions, ai as getHbdAssetGeneralInfoQueryOptions, aj as getHbdAssetTransactionsQueryOptions, ak as getHiveAssetGeneralInfoQueryOptions, al as getHiveAssetMetricQueryOptions, am as getHiveAssetTransactionsQueryOptions, an as getHiveAssetWithdrawalRoutesQueryOptions, ao as getHiveEngineBalancesWithUsdQueryOptions, ap as getHiveEngineTokenGeneralInfoQueryOptions, aq as getHiveEngineTokenTransactionsQueryOptions, ar as getHiveEngineTokensBalancesQueryOptions, as as getHiveEngineTokensMarketQueryOptions, at as getHiveEngineTokensMetadataQueryOptions, au as getHiveEngineTokensMetricsQueryOptions, av as getHiveEngineUnclaimedRewardsQueryOptions, aw as getHivePowerAssetGeneralInfoQueryOptions, ax as getHivePowerAssetTransactionsQueryOptions, ay as getHivePowerDelegatesInfiniteQueryOptions, az as getHivePowerDelegatingsQueryOptions, aA as getPointsAssetGeneralInfoQueryOptions, aB as getPointsAssetTransactionsQueryOptions, aC as getPointsQueryOptions, aD as isEmptyDate, aE as parseAsset, aF as resolveHiveOperationFilters, aG as useClaimPoints, aH as useWalletOperation, aI as vestsToHp } from './get-hive-engine-token-general-info-query-options-C4g0wjAi.js';
import './utils-Cit-_MdN.js';

declare enum EcencyWalletCurrency {
    BTC = "BTC",
    ETH = "ETH",
    BNB = "BNB",
    SOL = "SOL"
}

declare enum EcencyWalletBasicTokens {
    Points = "POINTS",
    HivePower = "HP",
    Hive = "HIVE",
    HiveDollar = "HBD"
}

interface HiveKeys {
    ownerPublicKey?: string;
    activePublicKey?: string;
    postingPublicKey?: string;
    memoPublicKey?: string;
}
interface Payload$2 {
    currency: EcencyWalletCurrency;
    address: string;
    hiveKeys?: HiveKeys;
    walletAddresses?: Partial<Record<EcencyWalletCurrency, string>>;
    /** `buildWalletSignupMessage` signed by the wallet, see `signWalletMessage`. */
    signature: string;
}
declare function useCreateAccountWithWallets(username: string): _tanstack_react_query.UseMutationResult<Response, Error, Payload$2, unknown>;

interface Payload$1 {
    address: string;
    currency: EcencyWalletCurrency;
}
/** True when no account uses the address. Throws when that could not be found out. */
declare function useCheckWalletExistence(): _tanstack_react_query.UseMutationResult<boolean, Error, Payload$1, unknown>;

interface Payload {
    tokens: Record<string, string>;
    hiveKeys: {
        ownerPublicKey: string;
        activePublicKey: string;
        postingPublicKey: string;
        memoPublicKey: string;
    };
}
declare function useUpdateAccountWithWallets(username: string, accessToken: string | undefined): _tanstack_react_query.UseMutationResult<Response, Error, Payload, unknown>;

declare const index_useCheckWalletExistence: typeof useCheckWalletExistence;
declare const index_useCreateAccountWithWallets: typeof useCreateAccountWithWallets;
declare const index_useUpdateAccountWithWallets: typeof useUpdateAccountWithWallets;
declare namespace index {
  export { index_useCheckWalletExistence as useCheckWalletExistence, index_useCreateAccountWithWallets as useCreateAccountWithWallets, index_useUpdateAccountWithWallets as useUpdateAccountWithWallets };
}

interface EcencyTokenMetadata {
    address?: string;
    privateKey?: string;
    publicKey?: string;
    username?: string;
    currency?: string;
    custom?: boolean;
    type: string;
    /**
     * Represents showing of the token in the Ecency wallet
     */
    show?: boolean;
}

interface EcencyHiveKeys {
    username: string;
    owner: string;
    active: string;
    posting: string;
    memo: string;
    masterPassword: string;
    ownerPubkey: string;
    activePubkey: string;
    postingPubkey: string;
    memoPubkey: string;
}

interface AccountPointsResponse {
    points: string;
    unclaimed_points: string;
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
declare function buildTokensPayload(storedTokens: AccountProfile["tokens"], tokens: EcencyTokenMetadata[]): AccountProfile["tokens"];
/**
 * Saving of token(s) metadata to Hive profile
 * It may contain: external wallets(see EcencyWalletCurrency), Hive tokens arrangement
 *
 * Basically, this mutation is a convenient wrapper for update profile operation
 */
type SaveWalletInformationOptions = Pick<UseMutationOptions<unknown, Error, EcencyTokenMetadata[]>, "onSuccess" | "onError">;
declare function useSaveWalletInformationToMetadata(username: string, auth?: AuthContext, options?: SaveWalletInformationOptions): _tanstack_react_query.UseMutationResult<unknown, Error, EcencyTokenMetadata[], unknown>;

type TransferableCurrency = EcencyWalletCurrency.ETH | EcencyWalletCurrency.BNB | EcencyWalletCurrency.SOL | EcencyWalletCurrency.BTC;
interface ExternalTransferPayload {
    to: string;
    amount: string;
    /** EVM, BTC and SOL: the linked wallet address. The send is blocked if the active
     *  MetaMask account does not match it (funds safety). */
    expectedFrom?: string;
}
declare function useExternalTransfer(currency: TransferableCurrency): _tanstack_react_query.UseMutationResult<{
    txHash: string;
    currency: EcencyWalletCurrency.ETH | EcencyWalletCurrency.BNB;
} | {
    txHash: string;
    currency: EcencyWalletCurrency.SOL;
} | {
    txHash: string;
    currency: EcencyWalletCurrency.BTC;
}, Error, ExternalTransferPayload, unknown>;

interface ExternalWalletBalance {
    chain: string;
    unit: string;
    raw?: unknown;
    nodeId?: string;
    /**
     * Balance represented as a BigInt for convenience.
     */
    balanceBigInt: bigint;
    /**
     * Balance returned as a string to preserve precision for UIs that cannot
     * handle bigint values directly.
     */
    balanceString: string;
}
declare function useGetExternalWalletBalanceQuery(currency: EcencyWalletCurrency, address: string): _tanstack_react_query.UseQueryResult<ExternalWalletBalance, Error>;

declare function getTokenPriceQueryOptions(currency?: string): _tanstack_react_query.OmitKeyof<_tanstack_react_query.UseQueryOptions<number, Error, number, (string | undefined)[]>, "queryFn"> & {
    queryFn?: _tanstack_react_query.QueryFunction<number, (string | undefined)[], never> | undefined;
} & {
    queryKey: (string | undefined)[] & {
        [dataTagSymbol]: number;
        [dataTagErrorSymbol]: Error;
    };
};

declare function getAllTokensListQueryOptions(username?: string): _tanstack_react_query.OmitKeyof<_tanstack_react_query.UseQueryOptions<{
    basic: EcencyWalletBasicTokens[];
    external: EcencyWalletCurrency[];
    layer2: HiveEngineTokenMetadataResponse[];
    /** False when the empty list means that the side chain did not answer. */
    isLayer2Known: boolean;
}, Error, {
    basic: EcencyWalletBasicTokens[];
    external: EcencyWalletCurrency[];
    layer2: HiveEngineTokenMetadataResponse[];
    /** False when the empty list means that the side chain did not answer. */
    isLayer2Known: boolean;
}, (string | null)[]>, "queryFn"> & {
    queryFn?: _tanstack_react_query.QueryFunction<{
        basic: EcencyWalletBasicTokens[];
        external: EcencyWalletCurrency[];
        layer2: HiveEngineTokenMetadataResponse[];
        /** False when the empty list means that the side chain did not answer. */
        isLayer2Known: boolean;
    }, (string | null)[], never> | undefined;
} & {
    queryKey: (string | null)[] & {
        [dataTagSymbol]: {
            basic: EcencyWalletBasicTokens[];
            external: EcencyWalletCurrency[];
            layer2: HiveEngineTokenMetadataResponse[];
            /** False when the empty list means that the side chain did not answer. */
            isLayer2Known: boolean;
        };
        [dataTagErrorSymbol]: Error;
    };
};

declare function getAccountWalletListQueryOptions(username: string, currency?: string): _tanstack_react_query.OmitKeyof<_tanstack_react_query.UseQueryOptions<string[], Error, string[], string[]>, "queryFn"> & {
    queryFn?: _tanstack_react_query.QueryFunction<string[], string[], never> | undefined;
} & {
    queryKey: string[] & {
        [dataTagSymbol]: string[];
        [dataTagErrorSymbol]: Error;
    };
};

declare function getTokenOperationsQueryOptions(token: string, username: string, isForOwner?: boolean, currency?: string): _tanstack_react_query.OmitKeyof<_tanstack_react_query.UseQueryOptions<AssetOperation[], Error, AssetOperation[], (string | boolean)[]>, "queryFn"> & {
    queryFn?: _tanstack_react_query.QueryFunction<AssetOperation[], (string | boolean)[], never> | undefined;
} & {
    queryKey: (string | boolean)[] & {
        [dataTagSymbol]: AssetOperation[];
        [dataTagErrorSymbol]: Error;
    };
};

type HiveRole = "owner" | "active" | "posting" | "memo";
declare function deriveHiveKey(mnemonic: string, role: HiveRole, accountIndex?: number): {
    readonly privateKey: string;
    readonly publicKey: string;
};
declare function deriveHiveKeys(mnemonic: string, accountIndex?: number): {
    readonly owner: string;
    readonly active: string;
    readonly posting: string;
    readonly memo: string;
    readonly ownerPubkey: string;
    readonly activePubkey: string;
    readonly postingPubkey: string;
    readonly memoPubkey: string;
};

declare function deriveHiveMasterPasswordKey(username: string, masterPassword: string, role: HiveRole): {
    readonly privateKey: string;
    readonly publicKey: string;
};
declare function deriveHiveMasterPasswordKeys(username: string, masterPassword: string): {
    readonly owner: string;
    readonly active: string;
    readonly posting: string;
    readonly memo: string;
    readonly ownerPubkey: string;
    readonly activePubkey: string;
    readonly postingPubkey: string;
    readonly memoPubkey: string;
};

type HiveKeyDerivation = "bip44" | "master-password" | "unknown";
declare function detectHiveKeyDerivation(username: string, seed: string, type?: "active" | "owner"): Promise<HiveKeyDerivation>;

interface RequestArguments {
    method: string;
    params?: unknown[] | Record<string, unknown>;
}
interface EthereumProvider {
    isMetaMask?: boolean;
    request<T = unknown>(args: RequestArguments): Promise<T>;
}
declare global {
    interface Window {
        ethereum?: EthereumProvider;
    }
}
declare function getEvmChainConfig(currency: EcencyWalletCurrency): {
    chainId: string;
    name: string;
    rpcUrl: string;
    explorerUrl: string;
};
declare function getEvmExplorerUrl(currency: EcencyWalletCurrency, txHash: string): string;
declare function ensureEvmChain(currency: EcencyWalletCurrency): Promise<void>;
/** The fee of a transfer, when the wallet is on the network of the coin: only the send itself changes that. */
declare function estimateEvmGas(from: string, to: string, valueHex: string, currency: EcencyWalletCurrency): Promise<{
    gasLimit: string;
    gasPrice: string;
    estimatedFeeWei: bigint;
}>;
declare function formatWei(wei: bigint, decimals?: number): string;
declare function parseToWei(amount: string): string;
declare function sendEvmTransfer(to: string, amountWei: string, currency: EcencyWalletCurrency, expectedFrom?: string): Promise<string>;

declare function getSolExplorerUrl(signature: string): string;
declare function parseToLamports(amount: string): bigint;
declare function formatLamports(lamports: bigint, decimals?: number): string;
/**
 * Send SOL from the user's MetaMask Solana account.
 *
 * @param expectedFrom the linked SOL address; the send uses that account and is
 *   blocked with ACCOUNT_MISMATCH when MetaMask does not hold it (funds safety,
 *   as for ETH, BNB and BTC, #2129). Base58 addresses compare case-sensitively.
 */
declare function sendSolTransfer(to: string, amountSol: string, expectedFrom?: string): Promise<string>;

type WalletAddressMap = Partial<Record<EcencyWalletCurrency, string>>;
interface HivePublicKey {
    publicKey: string;
    role?: string;
    accountIndex: number;
    addressIndex: number;
}
/**
 * Fetch non-EVM addresses from MetaMask via the Wallet Standard protocol.
 *
 * MetaMask registers non-EVM wallets (Solana, Bitcoin) as separate Wallet Standard
 * wallets — they are NOT accessible through window.ethereum (EVM-only provider).
 */
declare function fetchMultichainAddresses(): Promise<WalletAddressMap>;
/**
 * Fetch the EVM address from MetaMask via window.ethereum.
 * Returns the first connected account address, or undefined on failure.
 */
declare function fetchEvmAddress(): Promise<string | undefined>;
/**
 * Discover all wallet addresses from MetaMask (EVM + non-EVM).
 * Returns a map of currency -> address. Partial results are returned on failure.
 */
declare function discoverMetaMaskWallets(): Promise<WalletAddressMap>;
/**
 * Install the Hive Snap in MetaMask.
 */
declare function installHiveSnap(): Promise<void>;
/**
 * Get Hive public keys from the MetaMask Hive Snap.
 * Returns owner, active, posting, and memo public keys.
 */
declare function getHivePublicKeys(): Promise<HivePublicKey[]>;

/**
 * True for a Bitcoin mainnet address with a valid checksum: bech32 (segwit v0),
 * bech32m (taproot and later witness versions), or Base58Check P2PKH / P2SH.
 */
declare function isBtcMainnetAddress(address: string): boolean;
/** bech32 is case-insensitive and stored lowercase; base58 is case-sensitive. */
declare function normalizeBtcAddress(address: string): string;
declare function getBtcExplorerUrl(txid: string): string;
declare function parseToSats(amount: string): bigint;
declare function formatSats(sats: bigint, decimals?: number): string;
/** Sign a text with the connected MetaMask Bitcoin account (BIP-322, base64). */
declare function signBtcMessage(address: string, message: string): Promise<string>;
/**
 * Send BTC from the user's MetaMask Bitcoin account.
 * MetaMask selects UTXOs and the fee rate in its own confirmation screen.
 *
 * @param expectedFrom the linked BTC address; the send is blocked with
 *   ACCOUNT_MISMATCH when the connected MetaMask account differs (funds safety).
 */
declare function sendBtcTransfer(to: string, amountBtc: string, expectedFrom?: string): Promise<string>;

interface WalletSignupKeys {
    ownerPublicKey: string;
    activePublicKey: string;
    postingPublicKey: string;
    memoPublicKey: string;
}
/**
 * The text a wallet signs to create a Hive account. The signup service builds the
 * same one from the request, so any change here has to be made there first.
 */
declare function buildWalletSignupMessage(username: string, currency: EcencyWalletCurrency, address: string, keys: WalletSignupKeys): string;
/**
 * Sign a text in MetaMask with the key of `address` on its own chain: `personal_sign`
 * for ETH and BNB (0x hex), ed25519 for SOL (base58), BIP-322 for BTC (base64).
 * Rejects with ACCOUNT_MISMATCH when MetaMask is on another SOL or BTC account.
 */
declare function signWalletMessage(currency: EcencyWalletCurrency, address: string, message: string): Promise<string>;

export { type AccountPointsResponse, AssetOperation, type EcencyHiveKeys, type EcencyTokenMetadata, EcencyWalletBasicTokens, EcencyWalletCurrency, index as EcencyWalletsPrivateApi, type ExternalWalletBalance, HiveEngineTokenMetadataResponse, type HiveKeyDerivation, type HivePublicKey, type HiveRole, type TransferableCurrency, type WalletAddressMap, type WalletSignupKeys, buildTokensPayload, buildWalletSignupMessage, deriveHiveKey, deriveHiveKeys, deriveHiveMasterPasswordKey, deriveHiveMasterPasswordKeys, detectHiveKeyDerivation, discoverMetaMaskWallets, ensureEvmChain, estimateEvmGas, fetchEvmAddress, fetchMultichainAddresses, formatLamports, formatSats, formatWei, getAccountWalletListQueryOptions, getAllTokensListQueryOptions, getBtcExplorerUrl, getEvmChainConfig, getEvmExplorerUrl, getHivePublicKeys, getSolExplorerUrl, getTokenOperationsQueryOptions, getTokenPriceQueryOptions, installHiveSnap, isBtcMainnetAddress, normalizeBtcAddress, parseToLamports, parseToSats, parseToWei, sendBtcTransfer, sendEvmTransfer, sendSolTransfer, signBtcMessage, signWalletMessage, useExternalTransfer, useGetExternalWalletBalanceQuery, useSaveWalletInformationToMetadata };
