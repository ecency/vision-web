import { HiveMarketAsset } from "../../market-pair";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { OrdersDataItem } from "@/entities";
import { getOrderBookQueryOptions, getQueryClient } from "@ecency/sdk";
import { error } from "@/features/shared";
import i18next from "i18next";

export namespace HiveMarket {
  interface ProcessingResult {
    tooMuchSlippage?: boolean;
    invalidAmount?: boolean;
    toAmount?: string;
    emptyOrderBook?: boolean;
  }

  function calculatePrice(intAmount: number, book: OrdersDataItem[], asset: "hive" | "hbd") {
    let available = book[0][asset] / 1000;
    let index = 0;
    while (available < intAmount && book.length > index + 1) {
      index++;
      available += book[index][asset] / 1000;
    }
    return +book[index].real_price;
  }

  export async function fetchHiveOrderBook() {
    try {
      // Never from the cache: the web client keeps answers for a minute.
      return await getQueryClient().fetchQuery({ ...getOrderBookQueryOptions(), staleTime: 0 });
    } catch (e) {
      error("Order book is empty.");
    }
    return null;
  }

  export function processHiveOrderBook(
    buyOrderBook: OrdersDataItem[],
    sellOrderBook: OrdersDataItem[],
    amount: string,
    asset: string
  ): ProcessingResult {
    if (buyOrderBook.length <= 0 || sellOrderBook.length <= 0) return { emptyOrderBook: true };

    const intAmount = +amount.replace(/,/gm, "");

    let tooMuchSlippage,
      invalidAmount = false;
    let availableInOrderBook,
      price = 0;
    let firstPrice = Infinity;
    let toAmount = "";
    let resultToAmount;

    if (asset === HiveMarketAsset.HIVE) {
      availableInOrderBook =
        buyOrderBook.map((item) => item.hive).reduce((acc, item) => acc + item, 0) / 1000;
      price = calculatePrice(intAmount, buyOrderBook, "hive");
      toAmount = intAmount * price + "";
      firstPrice = +buyOrderBook[0].real_price;
    } else if (asset === HiveMarketAsset.HBD) {
      availableInOrderBook =
        sellOrderBook.map((item) => item.hbd).reduce((acc, item) => acc + item, 0) / 1000;
      price = calculatePrice(intAmount, sellOrderBook, "hbd");
      toAmount = intAmount / price + "";
      firstPrice = +sellOrderBook[0].real_price;
    }

    if (!availableInOrderBook) return { emptyOrderBook: true };

    const slippage = Math.abs(price - firstPrice);
    tooMuchSlippage = slippage > 0.01;

    if (intAmount > availableInOrderBook) {
      invalidAmount = true;
    } else if (toAmount) {
      resultToAmount = toAmount;
      invalidAmount = false;
    }
    return { toAmount: resultToAmount, tooMuchSlippage, invalidAmount };
  }

  export async function getNewAmount(fromAmount: string, asset: HiveMarketAsset) {
    const book = await HiveMarket.fetchHiveOrderBook();
    const { toAmount: newToAmount, invalidAmount, emptyOrderBook } = HiveMarket.processHiveOrderBook(
      book?.bids ?? [],
      book?.asks ?? [],
      fromAmount,
      asset
    );
    // Never sign with the shown amount when the current book does not back it.
    if (emptyOrderBook) {
      throw new Error(i18next.t("market.engine-orderbook-empty"));
    }
    if (!newToAmount || invalidAmount) {
      throw new Error(i18next.t("market.invalid-amount"));
    }
    return newToAmount;
  }
}

interface Props {
  asset: HiveMarketAsset;
  amount: string;
  setToAmount: (amount: string) => void;
  setLoading: (v: boolean) => void;
  setInvalidAmount: (v: boolean) => void;
  setTooMuchSlippage: (v: boolean) => void;
}

export const HiveMarketRateListener = ({
  asset,
  amount,
  setToAmount,
  setLoading,
  setInvalidAmount,
  setTooMuchSlippage
}: Props) => {
  const [buyOrderBook, setBuyOrderBook] = useState<OrdersDataItem[]>([]);
  const [sellOrderBook, setSellOrderBook] = useState<OrdersDataItem[]>([]);

  const updateIntervalRef = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const fetchOrderBookRef = useRef<() => Promise<void>>(async () => {});
  const isFetchingRef = useRef(false);

  const processOrderBook = useCallback(() => {
    const { tooMuchSlippage, invalidAmount, toAmount } = HiveMarket.processHiveOrderBook(
      buyOrderBook,
      sellOrderBook,
      amount,
      asset
    );
    setTooMuchSlippage(!!tooMuchSlippage);
    setInvalidAmount(!!invalidAmount);
    // Without a quote the amount of an earlier one must not stay.
    setToAmount(toAmount || "0");
  }, [amount, asset, buyOrderBook, sellOrderBook, setInvalidAmount, setToAmount, setTooMuchSlippage]);

  const fetchOrderBook = useCallback(async () => {
    if (isFetchingRef.current) {
      return;
    }

    isFetchingRef.current = true;
    setLoading(true);
    try {
      const book = await HiveMarket.fetchHiveOrderBook();
      if (book) {
        setBuyOrderBook(book.bids);
        setSellOrderBook(book.asks);
      }
    } finally {
      isFetchingRef.current = false;
      setLoading(false);
    }
  }, [setLoading]);

  useEffect(() => {
    fetchOrderBookRef.current = fetchOrderBook;
  }, [fetchOrderBook]);

  useEffect(() => {
    fetchOrderBookRef.current();
    updateIntervalRef.current = setInterval(() => fetchOrderBookRef.current(), 60000);
    return () => clearInterval(updateIntervalRef.current);
  }, [asset]);

  useEffect(() => {
    processOrderBook();
  }, [processOrderBook]);

  return <></>;
};
