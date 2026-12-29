"use client";

import React, { type RefObject, useMemo, useRef, useState } from "react";
import Decimal from "decimal.js";
import { useQuery } from "@tanstack/react-query";
import { Alert } from "@ui/alert";
import { Button } from "@ui/button";
import {
  AssetOperation,
  getHiveEngineTokensBalancesQueryOptions,
  getHiveEngineTokensMetadataQueryOptions,
  type HiveEngineTokenMetadataResponse,
  getHiveEngineOpenOrders,
  getHiveEngineOrderBook,
  getHiveEngineTradeHistory
} from "@ecency/sdk";
import {
  HiveEngineOpenOrder,
  HiveEngineOrderBookEntry,
  HiveEngineTokenInfo,
  HiveEngineTradeHistoryEntry
} from "@/entities";
import { success, error } from "@/features/shared";
import { WalletOperationsDialog } from "@/features/wallet";
import i18next from "i18next";
import {
  EngineMarketSummary,
  EngineOrderBook,
  EngineOrderForm,
  EngineOpenOrders,
  EngineTradeHistory
} from "./";
import { useActiveAccount } from "@/core/hooks";
import { useEngineMarketOrderMutation } from "@/api/sdk-mutations";
import { formatError } from "@/api/format-error";

interface Props {
  symbol: string;
  tokenInfo?: HiveEngineTokenInfo;
  tokensLoading: boolean;
  className?: string;
}

const QUOTE_SYMBOL = "SWAP.HIVE";

/** One token's market. Keyed by it: a price or quantity typed for one token never stays for the next. */
export function EngineMarketSection(props: Props) {
  // Of any token: an order for one changes the SWAP.HIVE that the next one is bought with.
  const lastOrderAtRef = useRef(0);
  return <TokenMarketSection key={props.symbol} {...props} lastOrderAtRef={lastOrderAtRef} />;
}

function TokenMarketSection({
  symbol,
  tokenInfo,
  tokensLoading,
  className,
  lastOrderAtRef
}: Props & { lastOrderAtRef: RefObject<number> }) {
  const { username: activeUsername } = useActiveAccount();
  const username = activeUsername ?? undefined;

  const [prefillBuyPrice, setPrefillBuyPrice] = useState<string | undefined>();
  const [prefillSellPrice, setPrefillSellPrice] = useState<string | undefined>();
  const [prefillBuyKey, setPrefillBuyKey] = useState(0);
  const [prefillSellKey, setPrefillSellKey] = useState(0);

  const { mutateAsync: executeMarketOrder, isPending: isSigning } = useEngineMarketOrderMutation();

  const tokenDefinitionQuery = useQuery({
    ...getHiveEngineTokensMetadataQueryOptions(symbol ? [symbol] : []),
    enabled: !!symbol
  });

  const tokenDefinition = (tokenDefinitionQuery.data as HiveEngineTokenMetadataResponse[] | undefined)?.[0];
  const tokenPrecision = tokenDefinition?.precision ?? 8;

  const orderBookQuery = useQuery({
    queryKey: ["hive-engine-order-book", symbol],
    queryFn: () => getHiveEngineOrderBook<HiveEngineOrderBookEntry>(symbol),
    enabled: !!symbol,
    // It is asked again soon anyway.
    retry: 1,
    refetchInterval: 10000
  });

  const tradeHistoryQuery = useQuery({
    queryKey: ["hive-engine-trades", symbol],
    queryFn: () => getHiveEngineTradeHistory<HiveEngineTradeHistoryEntry>(symbol),
    enabled: !!symbol,
    retry: 1,
    refetchInterval: 15000
  });

  // The side chain carries an order out some seconds after the page has read everything again.
  const soonAfterAnOrder = (otherwise: number) => () =>
    Date.now() - lastOrderAtRef.current < 30000 ? 4000 : otherwise;

  const balancesQuery = useQuery({
    ...getHiveEngineTokensBalancesQueryOptions(username ?? ""),
    enabled: !!username,
    retry: 1,
    // An order is refused above it, so a deposit has to show up, and not the balance of the last visit.
    refetchOnMount: "always",
    refetchInterval: soonAfterAnOrder(20000)
  });

  const openOrdersQuery = useQuery({
    queryKey: ["hive-engine-open-orders", username, symbol],
    queryFn: () => getHiveEngineOpenOrders(username!, symbol),
    enabled: !!username && !!symbol,
    retry: 1,
    refetchInterval: soonAfterAnOrder(20000)
  });

  // A read that failed gives no list: no balance is known then.
  const balances = username ? balancesQuery.data : undefined;
  const balanceOf = (token: string) =>
    balances && (balances.find((item) => item.symbol === token)?.balance ?? "0");

  const orderBook = orderBookQuery.data;
  const sortedOrderBook = useMemo(() => {
    const buyOrders = orderBook?.buy ? [...orderBook.buy] : [];
    const sellOrders = orderBook?.sell ? [...orderBook.sell] : [];

    const toDecimal = (value?: string) => {
      try {
        return new Decimal(value ?? 0);
      } catch (e) {
        return new Decimal(0);
      }
    };

    buyOrders.sort((a, b) => toDecimal(b.price).comparedTo(toDecimal(a.price)));
    sellOrders.sort((a, b) => toDecimal(a.price).comparedTo(toDecimal(b.price)));

    return { buy: buyOrders, sell: sellOrders };
  }, [orderBook]);
  const tradeHistory = useMemo(() => {
    const trades = tradeHistoryQuery.data ? [...tradeHistoryQuery.data] : [];
    return trades.sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0));
  }, [tradeHistoryQuery.data]);
  const openOrders = username ? openOrdersQuery.data ?? [] : [];

  const bestAsk = sortedOrderBook.sell[0]?.price;
  const bestBid = sortedOrderBook.buy[0]?.price;

  const swapHiveDepositMemo =
    '{"id":"ssc-mainnet-hive","json":{"contractName":"hivepegged","contractAction":"buy","contractPayload":{}}}';
  const depositLabel = i18next.t("market.engine.deposit");
  const depositInstructions = username
    ? i18next.t("market.engine.deposit-instructions", { memo: swapHiveDepositMemo })
    : undefined;

  const depositAction = username ? (
    <WalletOperationsDialog
      className="shrink-0"
      operation={AssetOperation.Transfer}
      asset="HIVE"
      to="honey-swap"
      initialData={{ memo: swapHiveDepositMemo }}
      title={depositInstructions}
    >
      <Button
        appearance="link"
        size="xs"
        className="px-0 text-xs"
        title={depositInstructions}
      >
        {depositLabel}
      </Button>
    </WalletOperationsDialog>
  ) : (
    <Button
      appearance="link"
      size="xs"
      className="px-0 text-xs shrink-0"
      onClick={() => error(i18next.t("market.engine.login-required"))}
      title={i18next.t("market.engine.login-required")}
    >
      {depositLabel}
    </Button>
  );

  const requireAuth = () => {
    if (!username) {
      error(i18next.t("market.engine.login-required"));
      return false;
    }
    return true;
  };

  const refreshData = async () => {
    lastOrderAtRef.current = Date.now();
    await Promise.all([
      orderBookQuery.refetch(),
      tradeHistoryQuery.refetch(),
      openOrdersQuery.refetch(),
      balancesQuery.refetch()
    ]);
  };

  const handleBuy = async ({ price, quantity }: { price: string; quantity: string }) => {
    if (!requireAuth()) {
      throw new Error(i18next.t("market.engine.login-required"));
    }

    try {
      await executeMarketOrder({ action: "buy", symbol, quantity, price });
      success(i18next.t("market.engine.order-placed"));
      await refreshData();
    } catch (err) {
      error(...formatError(err));
      throw err;
    }
  };

  const handleSell = async ({ price, quantity }: { price: string; quantity: string }) => {
    if (!requireAuth()) {
      throw new Error(i18next.t("market.engine.login-required"));
    }

    try {
      await executeMarketOrder({ action: "sell", symbol, quantity, price });
      success(i18next.t("market.engine.order-placed"));
      await refreshData();
    } catch (err) {
      error(...formatError(err));
      throw err;
    }
  };

  const handleCancel = async (order: HiveEngineOpenOrder) => {
    if (!requireAuth()) {
      return;
    }

    try {
      await executeMarketOrder({
        action: "cancel",
        symbol,
        orderId: order.id,
        orderType: order.type
      });
      success(i18next.t("market.engine.order-cancelled"));
      await refreshData();
    } catch (err) {
      error(...formatError(err));
    }
  };

  const handleSelectPrice = (price: string, type: "buy" | "sell") => {
    if (type === "buy") {
      setPrefillBuyPrice(price);
      setPrefillBuyKey((key) => key + 1);
    } else {
      setPrefillSellPrice(price);
      setPrefillSellKey((key) => key + 1);
    }
  };

  const isUnread = (query: { data?: unknown; errorUpdateCount: number }) =>
    !query.data && query.errorUpdateCount > 0;

  return (
    <div className={className}>
      <EngineMarketSummary token={tokenInfo} loading={tokensLoading} symbol={symbol} />

      <div className="mt-6 flex flex-col gap-6">
        <div className="grid gap-6 md:grid-cols-2">
          <EngineOrderForm
            type="buy"
            symbol={symbol}
            quoteSymbol={QUOTE_SYMBOL}
            available={balanceOf(QUOTE_SYMBOL)}
            precision={tokenPrecision}
            bestPrice={bestAsk}
            prefillPrice={prefillBuyPrice}
            prefillKey={prefillBuyKey}
            disabled={!username || balancesQuery.isLoading || isSigning}
            onSubmit={handleBuy}
            balanceAction={depositAction}
          />
          <EngineOrderForm
            type="sell"
            symbol={symbol}
            quoteSymbol={QUOTE_SYMBOL}
            available={balanceOf(symbol)}
            precision={tokenPrecision}
            bestPrice={bestBid}
            prefillPrice={prefillSellPrice}
            prefillKey={prefillSellKey}
            disabled={!username || balancesQuery.isLoading || isSigning}
            onSubmit={handleSell}
          />
        </div>

        {isUnread(balancesQuery) && (
          <Alert appearance="warning">{i18next.t("profile-wallet.balance-load-error")}</Alert>
        )}
        {[orderBookQuery, tradeHistoryQuery, openOrdersQuery].some(isUnread) && (
          <Alert appearance="warning">{i18next.t("market.engine-orderbook-unread")}</Alert>
        )}

        {username ? (
          <EngineOpenOrders
            orders={openOrders}
            // Also while no node answers, it is asked again. "No open orders" would be a guess.
            loading={!openOrdersQuery.data}
            symbol={symbol}
            onCancel={handleCancel}
          />
        ) : (
          <div className="rounded border border-border-default p-4 text-center text-sm text-text-muted">
            {i18next.t("market.engine.login-to-trade")}
          </div>
        )}

        <EngineOrderBook
          buy={sortedOrderBook.buy}
          sell={sortedOrderBook.sell}
          loading={!orderBookQuery.data}
          symbol={symbol}
          onSelectPrice={handleSelectPrice}
        />

        <EngineTradeHistory
          trades={tradeHistory}
          loading={!tradeHistoryQuery.data}
          symbol={symbol}
        />
      </div>
    </div>
  );
}
