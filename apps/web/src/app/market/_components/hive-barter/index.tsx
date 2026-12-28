import { decimalCommaInput, withDecimalPoint } from "@/utils/decimal-point";
import React, { useEffect, useRef, useState } from "react";
import { FormControl, InputGroup } from "@ui/input";
import { Button } from "@ui/button";
import { Form } from "@ui/form";
import { BuySellHiveTransactionType } from "@/enums";
import { error, Skeleton } from "@/features/shared";
import { BuySellHiveDialog } from "@/features/shared/buy-sell-hive";
import i18next from "i18next";
import Decimal from "decimal.js";

interface Props {
  type: 1 | 2;
  available: string;
  username: string;
  peakValue: number;
  basePeakValue: number;
  loading: boolean;
  onClickPeakValue: (value: any) => void;
  onTransactionSuccess?: () => void;
  prefilledAmount?: any;
  prefilledTotal?: any;
  isInline?: boolean;
}

export const HiveBarter = ({
  type,
  available,
  peakValue,
  loading,
  username,
  basePeakValue,
  onClickPeakValue,
  onTransactionSuccess,
  prefilledAmount,
  prefilledTotal,
  isInline
}: Props) => {
  // An order fills only at the price of the best one in the book or a better one, so a buy is
  // never rounded below its price and a sell never above it.
  const rounding = type === 1 ? Decimal.ROUND_UP : Decimal.ROUND_DOWN;
  const toPrice = (value: number) => new Decimal(value || 0).toFixed(6, rounding);
  const [price, setPriceState] = useState(() => toPrice(peakValue));
  // A click in the order book changes the price and the amount in one commit:
  // the amount has to be worked out from the new price, not the rendered one.
  const priceRef = useRef(price);
  const setPrice = (value: string) => {
    priceRef.current = value;
    setPriceState(value);
  };
  const [amount, setAmount] = useState<any>(0.0);
  const [total, setTotal] = useState<any>(0.0);
  const [transaction, setTransaction] = useState<
    | BuySellHiveTransactionType.Sell
    | BuySellHiveTransactionType.Buy
    | BuySellHiveTransactionType.None
  >(BuySellHiveTransactionType.None);

  useEffect(() => {
    if (peakValue) {
      setPrice(toPrice(peakValue));
      if (parseFloat(amount) > 0 && Number.isFinite(parseFloat(amount))) {
        setAmountValue(`${amount}`);
      }
    }
    // On a phone one form is switched between buying and selling, which round differently.
  }, [peakValue, type]);

  useEffect(() => {
    if (+prefilledAmount > 0) {
      setAmountValue((+prefilledAmount).toFixed(3));
    } else if (+prefilledTotal > 0) {
      setTotalValue((+prefilledTotal).toFixed(3));
    }
  }, [prefilledAmount, prefilledTotal]);

  const fixDecimals = (value: string, decimals: number): string => {
    let splittedValue = value.split(".");
    let valueAfterPoints = splittedValue[1];
    if (valueAfterPoints && valueAfterPoints.length > decimals) {
      valueAfterPoints = valueAfterPoints.substring(0, decimals);
      error(i18next.t("market.decimal-error", { decimals }));
      return `${splittedValue[0] + "." + valueAfterPoints}`;
    }
    return value;
  };

  const totalOf = (amount: number | string) =>
    new Decimal(parseFloat(`${amount}`) || 0)
      .mul(parseFloat(priceRef.current) || 0)
      .toFixed(3, rounding);

  const setTotalValue = (value: any) => {
    setTotal(isNaN(value) ? 0 : value.includes(".") ? fixDecimals(value, 3) : value);
    const price = parseFloat(priceRef.current) || 0;
    setAmount(
      price > 0
        ? new Decimal(parseFloat(value) || 0)
            .div(price)
            .toFixed(3, type === 1 ? Decimal.ROUND_DOWN : Decimal.ROUND_UP)
        : 0
    );
  };

  const setAmountValue = (value: any) => {
    const amount = value.includes(".") ? fixDecimals(value, 3) : value;
    setAmount(amount);
    setTotal(totalOf(amount));
  };

  const setPriceValue = (value: any) => {
    setPrice(value.includes(".") ? fixDecimals(value, 6) : value);
    setTotal(totalOf(amount));
  };

  const takeBestPrice = () => {
    if (!(basePeakValue > 0)) return;
    setPriceValue(toPrice(basePeakValue));
    onClickPeakValue(basePeakValue);
  };

  const getAvailable = (value: string) => value.split(" ")[0];

  const prefillFromBalance = () => {
    if (type === 1) {
      setTotalValue(getAvailable(available));
    } else if (type === 2) {
      setAmountValue(getAvailable(available));
    }
  };

  let totalValue = parseFloat(total);
  const disabled = !(totalValue > 0 && parseFloat(amount) > 0);

  return loading ? (
    <Skeleton className="loading-hive" />
  ) : (
    <div className={"p-2 " + (isInline ? "flex-1" : "border p-3 rounded")}>
      <div className={"flex justify-between items-center " + (isInline ? "mb-3" : "")}>
        {isInline ? (
          <span className="font-bold">
            {type === 1 ? i18next.t("market.buy") : i18next.t("market.sell")} HIVE
          </span>
        ) : (
          <h3 className="mb-0">
            {type === 1 ? i18next.t("market.buy") : i18next.t("market.sell")} HIVE
          </h3>
        )}
        <div>
          <small
            className="flex cursor-pointer"
            role="button"
            tabIndex={0}
            onClick={() => prefillFromBalance()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                prefillFromBalance();
              }
            }}
          >
            <div className="mr-1 text-blue-dark-sky">{i18next.t("market.available")}:</div>
            <div>{available}</div>
          </small>
          <small className="flex">
            <div className="mr-1 text-blue-dark-sky">
              {type === 1 ? i18next.t("market.lowest-ask") : i18next.t("market.highest-bid")}:
            </div>
            <div
              role="button"
              tabIndex={0}
              onClick={takeBestPrice}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  takeBestPrice();
                }
              }}
              className="pointer"
            >
              {toPrice(basePeakValue)}
            </div>
          </small>
        </div>
      </div>
      {isInline ? <></> : <hr />}
      <Form
        onSubmit={(e) => {
          e.preventDefault();
          setTransaction(
            type === 1 ? BuySellHiveTransactionType.Buy : BuySellHiveTransactionType.Sell
          );
        }}
      >
        <div className="mb-4">
          <label className={isInline ? "font-small" : ""}>{i18next.t("market.price")}</label>
          <InputGroup append="HBD/HIVE">
            <FormControl
              type="text"
              {...decimalCommaInput}
              value={price}
              placeholder="0.0"
              onChange={(e) => setPriceValue(withDecimalPoint(e.target.value))}
            />
          </InputGroup>
        </div>

        <div className="mb-4">
          <label className={isInline ? "font-small" : ""}>{i18next.t("market.amount")}</label>
          <InputGroup append="HIVE">
            <FormControl
              type="text"
              {...decimalCommaInput}
              placeholder="0.0"
              value={isNaN(amount) ? 0 : amount}
              onChange={(e) => setAmountValue(withDecimalPoint(e.target.value))}
            />
          </InputGroup>
        </div>

        <div className="mb-4">
          <label className={isInline ? "font-small" : ""}>{i18next.t("market.total")}</label>
          <InputGroup append="HBD">
            <FormControl
              type="text"
              {...decimalCommaInput}
              placeholder="0.0"
              value={isNaN(total) ? 0 : total}
              onChange={(e) => setTotalValue(withDecimalPoint(e.target.value))}
            />
          </InputGroup>
        </div>
        <Button className="block" type="submit" disabled={disabled}>
          {type === 1 ? i18next.t("market.buy") : i18next.t("market.sell")}
        </Button>
      </Form>
      {transaction !== BuySellHiveTransactionType.None && (
        <BuySellHiveDialog
          type={transaction}
          onHide={() => setTransaction(BuySellHiveTransactionType.None)}
          onTransactionSuccess={onTransactionSuccess}
          values={{
            total: parseFloat(total),
            amount: parseFloat(amount),
            price: parseFloat(price),
            available: parseFloat(available)
          }}
        />
      )}
    </div>
  );
};
