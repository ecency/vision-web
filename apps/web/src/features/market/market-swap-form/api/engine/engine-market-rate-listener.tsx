import React, { useCallback, useEffect, useMemo, useRef } from "react";
import Decimal from "decimal.js";
import i18next from "i18next";

import { getHiveEngineOrderBook } from "@ecency/sdk";
import { HiveEngineOrderBookEntry } from "@/entities";

import { isEnginePair, isEngineToken, isSwapHiveAsset, MarketAsset } from "../../market-pair";

type EngineOrderBook = {
  buy: HiveEngineOrderBookEntry[];
  sell: HiveEngineOrderBookEntry[];
};

interface ProcessingResult {
  tooMuchSlippage?: boolean;
  invalidAmount?: boolean;
  toAmount?: string;
  /** Price of the worst level the amount reaches. */
  limitPrice?: string;
  emptyOrderBook?: boolean;
}

const DEFAULT_PRECISION = 8;
const INITIAL_ORDERBOOK_LIMIT = 25;
const MAX_ORDERBOOK_LIMIT = 400;

const parseAmount = (amount: string) => {
  const normalized = amount.replace(/,/g, "");
  if (!normalized) {
    return new Decimal(0);
  }

  try {
    return new Decimal(normalized);
  } catch (err) {
    return new Decimal(0);
  }
};

const formatAmount = (value: Decimal, precision: number) => {
  try {
    return value.toFixed(precision, Decimal.ROUND_DOWN);
  } catch (e) {
    return value.toString();
  }
};

export const getEngineSymbolFromPair = (fromAsset: MarketAsset, toAsset: MarketAsset) => {
  if (isEngineToken(fromAsset)) {
    return fromAsset;
  }

  if (isEngineToken(toAsset)) {
    return toAsset;
  }

  return undefined;
};

const calculateSlippage = (firstPrice: Decimal, effectivePrice: Decimal) => {
  if (firstPrice.eq(0)) {
    return new Decimal(0);
  }

  return effectivePrice.minus(firstPrice).abs().dividedBy(firstPrice);
};

const processSellOrder = (amount: Decimal, orderBook: HiveEngineOrderBookEntry[]) => {
  if (!orderBook.length) {
    return { emptyOrderBook: true } as ProcessingResult;
  }

  const totalAvailable = orderBook.reduce((acc, order) => acc.plus(new Decimal(order.quantity || 0)), new Decimal(0));

  if (amount.gt(totalAvailable)) {
    return { invalidAmount: true } as ProcessingResult;
  }

  let remaining = amount;
  let accumulated = new Decimal(0);
  let effectivePrice = new Decimal(0);

  const firstPrice = new Decimal(orderBook[0].price || 0);

  for (const order of orderBook) {
    if (remaining.lte(0)) {
      break;
    }

    const quantity = new Decimal(order.quantity || 0);
    const price = new Decimal(order.price || 0);
    const tradable = Decimal.min(quantity, remaining);

    accumulated = accumulated.plus(tradable.mul(price));
    remaining = remaining.minus(tradable);
    effectivePrice = price;
  }

  const averagePrice = accumulated.dividedBy(amount);
  const slippage = calculateSlippage(firstPrice, averagePrice);

  return {
    toAmount: formatAmount(accumulated, DEFAULT_PRECISION),
    limitPrice: effectivePrice.toFixed(),
    tooMuchSlippage: slippage.gt(0.05),
    invalidAmount: false
  } as ProcessingResult;
};

const processBuyOrder = (
  amount: Decimal,
  orderBook: HiveEngineOrderBookEntry[],
  tokenPrecision: number
) => {
  if (!orderBook.length) {
    return { emptyOrderBook: true } as ProcessingResult;
  }

  const totalCost = orderBook.reduce(
    (acc, order) => acc.plus(new Decimal(order.quantity || 0).mul(new Decimal(order.price || 0))),
    new Decimal(0)
  );

  if (amount.gt(totalCost)) {
    return { invalidAmount: true } as ProcessingResult;
  }

  let remaining = amount;
  let accumulated = new Decimal(0);
  let consumedTokens = new Decimal(0);

  const firstPrice = new Decimal(orderBook[0].price || 0);

  // The contract locks quantity x limit price before it matches, and returns what is
  // left. That product is the most the order can spend, for instance when the cheaper
  // levels are gone by then, so it stays within the amount that was entered. Of the
  // levels reached, the limit is the one that buys the most that way.
  let quantityToBuy = new Decimal(0);
  let limitPrice = firstPrice;
  let cost = new Decimal(0);

  for (const order of orderBook) {
    if (remaining.lte(0)) {
      break;
    }

    const quantity = new Decimal(order.quantity || 0);
    const price = new Decimal(order.price || 0);
    const orderCost = quantity.mul(price);

    const spent = Decimal.min(remaining, orderCost);
    consumedTokens = consumedTokens.plus(spent.eq(orderCost) ? quantity : spent.dividedBy(price));
    accumulated = accumulated.plus(spent);
    remaining = remaining.minus(spent);

    const backed = Decimal.min(consumedTokens, amount.dividedBy(price));
    if (backed.gt(quantityToBuy)) {
      quantityToBuy = backed;
      limitPrice = price;
      cost = accumulated.minus(consumedTokens.minus(backed).mul(price));
    }
  }

  if (quantityToBuy.lte(0)) {
    return { invalidAmount: true } as ProcessingResult;
  }

  const averagePrice = cost.dividedBy(quantityToBuy);
  const slippage = calculateSlippage(firstPrice, averagePrice);

  return {
    toAmount: formatAmount(quantityToBuy, tokenPrecision),
    limitPrice: limitPrice.toFixed(),
    tooMuchSlippage: slippage.gt(0.05),
    invalidAmount: false
  } as ProcessingResult;
};

export const EngineMarket = {
  async fetchOrderBook(symbol: string, limit: number = 50): Promise<EngineOrderBook | null> {
    if (!symbol) {
      return null;
    }

    return getHiveEngineOrderBook(symbol, limit);
  },

  processOrderBook(
    buyOrderBook: HiveEngineOrderBookEntry[],
    sellOrderBook: HiveEngineOrderBookEntry[],
    amount: string,
    fromAsset: MarketAsset,
    toAsset: MarketAsset,
    tokenPrecision: number = DEFAULT_PRECISION
  ): ProcessingResult {
    if (!isEnginePair(fromAsset, toAsset)) {
      return {};
    }

    const quantity = parseAmount(amount);

    if (isEngineToken(fromAsset) && isSwapHiveAsset(toAsset)) {
      if (!buyOrderBook.length) {
        return { emptyOrderBook: true, toAmount: "0" };
      }

      if (quantity.lte(0)) {
        return { toAmount: "0" };
      }

      return processSellOrder(quantity, buyOrderBook);
    }

    if (isSwapHiveAsset(fromAsset) && isEngineToken(toAsset)) {
      if (!sellOrderBook.length) {
        return { emptyOrderBook: true, toAmount: "0" };
      }

      if (quantity.lte(0)) {
        return { toAmount: "0" };
      }

      return processBuyOrder(quantity, sellOrderBook, tokenPrecision);
    }

    return {};
  },

  async getNewQuote(
    fromAmount: string,
    fromAsset: MarketAsset,
    toAsset: MarketAsset,
    tokenPrecision: number = DEFAULT_PRECISION
  ) {
    const symbol = getEngineSymbolFromPair(fromAsset, toAsset);

    // As deep as the form reads: a swap it could quote must be quotable here too.
    const orderBook =
      symbol &&
      (await EngineMarket.fetchOrderBook(symbol, MAX_ORDERBOOK_LIMIT).catch(() => {
        throw new Error(i18next.t("market.engine-orderbook-unread"));
      }));

    if (!orderBook) {
      throw new Error(i18next.t("market.engine-orderbook-empty"));
    }

    const { toAmount, limitPrice, emptyOrderBook } = EngineMarket.processOrderBook(
      orderBook.buy,
      orderBook.sell,
      fromAmount,
      fromAsset,
      toAsset,
      tokenPrecision
    );

    // Never sign with the shown amount when the current book does not back it.
    if (!toAmount || !limitPrice || emptyOrderBook) {
      throw new Error(i18next.t("market.engine-orderbook-thin"));
    }

    return { toAmount, limitPrice };
  }
};

/** `unread`: no node has answered yet, so what is on offer is not known. */
export type EngineOrderBookState = "ok" | "empty" | "insufficient" | "unread";

interface Props {
  fromAsset: MarketAsset;
  toAsset: MarketAsset;
  amount: string;
  setToAmount: (amount: string) => void;
  loading: boolean;
  setLoading: (value: boolean) => void;
  setInvalidAmount: (value: boolean) => void;
  setTooMuchSlippage: (value: boolean) => void;
  setOrderBookState?: (value: EngineOrderBookState) => void;
  tokenPrecision?: number;
  coverageAmount?: string;
}

export const EngineMarketRateListener = ({
  fromAsset,
  toAsset,
  amount,
  setToAmount,
  setLoading,
  setInvalidAmount,
  setTooMuchSlippage,
  setOrderBookState,
  tokenPrecision = DEFAULT_PRECISION,
  coverageAmount
}: Props) => {
  const buyOrderBookRef = useRef<HiveEngineOrderBookEntry[]>([]);
  const sellOrderBookRef = useRef<HiveEngineOrderBookEntry[]>([]);
  /** Of the token that is on: whether the two books above are its own, or why they are not. */
  const readRef = useRef<"loading" | "failed" | "done">("loading");
  const setLoadingRef = useRef(setLoading);
  const setOrderBookStateRef = useRef(setOrderBookState);

  const symbol = useMemo(() => getEngineSymbolFromPair(fromAsset, toAsset), [fromAsset, toAsset]);
  const coverageDecimal = useMemo(() => {
    if (!coverageAmount) {
      return null;
    }

    const parsed = parseAmount(coverageAmount);
    return parsed.gt(0) ? parsed : null;
  }, [coverageAmount]);

  const process = useCallback(
    (
      nextBuyOrderBook: HiveEngineOrderBookEntry[] = buyOrderBookRef.current,
      nextSellOrderBook: HiveEngineOrderBookEntry[] = sellOrderBookRef.current
    ) => {
      if (!symbol) {
        setOrderBookState?.("ok");
        return;
      }

      if (readRef.current !== "done") {
        setOrderBookState?.(readRef.current === "failed" ? "unread" : "ok");
        setInvalidAmount(false);
        setTooMuchSlippage(false);
        setToAmount("0");
        return;
      }

      const { invalidAmount, tooMuchSlippage, toAmount: calculatedAmount, emptyOrderBook } =
        EngineMarket.processOrderBook(
          nextBuyOrderBook,
          nextSellOrderBook,
          amount,
          fromAsset,
          toAsset,
          tokenPrecision
        );

      if (emptyOrderBook) {
        setOrderBookState?.("empty");
      } else if (invalidAmount) {
        setOrderBookState?.("insufficient");
      } else {
        setOrderBookState?.("ok");
      }

      setInvalidAmount(!!invalidAmount && !emptyOrderBook);
      setTooMuchSlippage(!!tooMuchSlippage && !emptyOrderBook);

      // Without a quote the amount of an earlier one must not stay.
      setToAmount(calculatedAmount ?? "0");
    },
    [
      amount,
      fromAsset,
      setInvalidAmount,
      setOrderBookState,
      setTooMuchSlippage,
      setToAmount,
      symbol,
      tokenPrecision,
      toAsset
    ]
  );

  const processRef = useRef(process);

  useEffect(() => {
    processRef.current = process;
  }, [process]);

  useEffect(() => {
    setLoadingRef.current = setLoading;
  }, [setLoading]);

  useEffect(() => {
    setOrderBookStateRef.current = setOrderBookState;
  }, [setOrderBookState]);

  // A book belongs to one token: the next one must not be quoted from it.
  useEffect(() => {
    buyOrderBookRef.current = [];
    sellOrderBookRef.current = [];
    readRef.current = "loading";
  }, [symbol]);

  useEffect(() => {
    let interval: NodeJS.Timeout | undefined;
    let left = false;

    const fetch = async () => {
      if (!symbol) {
        setOrderBookStateRef.current?.("ok");
        return;
      }

      setLoadingRef.current(true);
      try {
        let limit = INITIAL_ORDERBOOK_LIMIT;
        let book: EngineOrderBook | null = null;
        let nextBuy: HiveEngineOrderBookEntry[] = [];
        let nextSell: HiveEngineOrderBookEntry[] = [];

        const isSellingEngineToken = isEngineToken(fromAsset) && isSwapHiveAsset(toAsset);
        const isBuyingEngineToken = isSwapHiveAsset(fromAsset) && isEngineToken(toAsset);

        while (true) {
          book = await EngineMarket.fetchOrderBook(symbol, limit);

          if (!book) {
            nextBuy = [];
            nextSell = [];
            break;
          }

          nextBuy = book.buy ?? [];
          nextSell = book.sell ?? [];

          const shouldLimitByCoverage =
            !!coverageDecimal && (isSellingEngineToken || isBuyingEngineToken);

          if (!shouldLimitByCoverage) {
            break;
          }

          let coverageSatisfied = false;

          if (isSellingEngineToken) {
            const totalQuantity = nextBuy.reduce(
              (acc, order) => acc.plus(new Decimal(order.quantity || 0)),
              new Decimal(0)
            );
            coverageSatisfied = totalQuantity.gte(coverageDecimal);

            if (coverageSatisfied || nextBuy.length < limit) {
              break;
            }
          } else if (isBuyingEngineToken) {
            const totalCost = nextSell.reduce(
              (acc, order) =>
                acc.plus(new Decimal(order.quantity || 0).mul(new Decimal(order.price || 0))),
              new Decimal(0)
            );
            coverageSatisfied = totalCost.gte(coverageDecimal);

            if (coverageSatisfied || nextSell.length < limit) {
              break;
            }
          }

          if (limit >= MAX_ORDERBOOK_LIMIT) {
            break;
          }

          limit = Math.min(limit * 2, MAX_ORDERBOOK_LIMIT);
        }

        if (left) {
          return;
        }

        buyOrderBookRef.current = nextBuy;
        sellOrderBookRef.current = nextSell;
        readRef.current = "done";
        processRef.current(nextBuy, nextSell);
      } catch {
        // The book of ten seconds ago is still good for a quote, it is read again before signing.
        if (!left && readRef.current !== "done") {
          readRef.current = "failed";
          processRef.current();
        }
      } finally {
        setLoadingRef.current(false);
      }
    };

    fetch();
    interval = setInterval(fetch, 10000);

    return () => {
      left = true;
      if (interval) {
        clearInterval(interval);
      }
    };
  }, [
    coverageDecimal,
    fromAsset,
    symbol,
    toAsset
  ]);

  useEffect(() => {
    process();
  }, [amount, fromAsset, process, toAsset]);

  return <></>;
};
