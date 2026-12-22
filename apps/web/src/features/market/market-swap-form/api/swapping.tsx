import Decimal from "decimal.js";

import type { EngineMarketOrderPayload, LimitOrderCreatePayload } from "@ecency/sdk";
import { OrderIdPrefix } from "@/enums";

import { HiveMarketAsset, MarketAsset, isEnginePair, isEngineToken, isHiveMarketAsset, isSwapHiveAsset } from "../market-pair";
import { getEngineSymbolFromPair } from "./engine";

export enum SwappingMethod {
  HIVE = "hive",
  CUSTOM = "custom"
}

const ENGINE_PRICE_PRECISION = 8;
const SWAP_ORDER_ID_PREFIX = OrderIdPrefix.SWAP;
const HIVE_AMOUNT_PRECISION = 3;
const ORDER_EXPIRY_DAYS = 27;

const parseAmount = (value: string) => {
  try {
    return new Decimal(value.replace(/,/gm, "") || "0");
  } catch (e) {
    return new Decimal(0);
  }
};

export const getMarketSwappingMethods = (fromAsset: MarketAsset, toAsset: MarketAsset) => {
  if (isHiveMarketAsset(fromAsset) && isHiveMarketAsset(toAsset)) {
    return [SwappingMethod.HIVE];
  }

  if (isEnginePair(fromAsset, toAsset)) {
    return [SwappingMethod.CUSTOM]; // Engine pairs use SDK mutation
  }

  return [];
};

export interface SwapOptions {
  fromAsset: MarketAsset;
  fromAmount: string;
  toAsset: MarketAsset;
  toAmount: string;
  engineTokenPrecision?: number;
}

export interface EngineSwapOptions extends SwapOptions {
  /** Price of the worst order book level the quote used. */
  limitPrice: string;
}

// The least to receive is what is quoted, never more: rounded up, the order asks
// for a better price than the book has and rests unfilled. 15 digits drop the
// noise of floating point (434.99999999999994 is 435).
export const minToReceive = (amount: number) =>
  new Decimal(amount.toPrecision(15)).toFixed(HIVE_AMOUNT_PRECISION, Decimal.ROUND_DOWN);

/**
 * Build a LimitOrderCreatePayload for use with useLimitOrderCreateMutation.
 *
 * Handles the HIVE/HBD swap logic:
 * - Selling HIVE for HBD: amountToSell is HIVE, minToReceive is HBD
 * - Selling HBD for HIVE (buying HIVE): amountToSell is HBD, minToReceive is HIVE
 */
export function buildHiveSwapPayload(options: SwapOptions): LimitOrderCreatePayload | null {
  const fromAmount = +options.fromAmount.replace(/,/gm, "");
  const toAmount = +options.toAmount.replace(/,/gm, "");

  // The chain refuses an order that asks for nothing.
  if (!(+minToReceive(toAmount) > 0)) return null;

  // Calculate expiration (27 days from now)
  const expiration = new Date(Date.now());
  expiration.setDate(expiration.getDate() + ORDER_EXPIRY_DAYS);
  const expirationStr = expiration.toISOString().split(".")[0];

  // Generate order ID with swap prefix
  const orderId = Number(
    `${SWAP_ORDER_ID_PREFIX}${Math.floor(Date.now() / 1000)
      .toString()
      .slice(2)}`
  );

  if (options.fromAsset === HiveMarketAsset.HIVE) {
    // Selling HIVE for HBD
    return {
      amountToSell: `${fromAmount.toFixed(HIVE_AMOUNT_PRECISION)} HIVE`,
      minToReceive: `${minToReceive(toAmount)} HBD`,
      fillOrKill: false,
      expiration: expirationStr,
      orderId
    };
  } else if (options.fromAsset === HiveMarketAsset.HBD) {
    // Selling HBD for HIVE (buying HIVE)
    return {
      amountToSell: `${fromAmount.toFixed(HIVE_AMOUNT_PRECISION)} HBD`,
      minToReceive: `${minToReceive(toAmount)} HIVE`,
      fillOrKill: false,
      expiration: expirationStr,
      orderId
    };
  }

  return null;
}

/**
 * Build engine swap payload for SDK mutation.
 * Used by sign-methods.tsx with useEngineMarketOrderMutation.
 *
 * The limit is the worst level the quote used, not the average: at the average
 * the worse levels do not match and that part of the order rests in the book. Each
 * level still fills at its own price.
 */
export function buildEngineSwapPayload(
  options: EngineSwapOptions
): EngineMarketOrderPayload | null {
  const symbol = getEngineSymbolFromPair(options.fromAsset, options.toAsset);
  if (!symbol) return null;

  const fromAmount = parseAmount(options.fromAmount);
  const toAmount = parseAmount(options.toAmount);
  const limitPrice = parseAmount(options.limitPrice);
  if (fromAmount.lte(0) || toAmount.lte(0) || limitPrice.lte(0)) return null;

  const tokenPrecision = options.engineTokenPrecision ?? ENGINE_PRICE_PRECISION;

  if (isEngineToken(options.fromAsset) && isSwapHiveAsset(options.toAsset)) {
    return {
      action: "sell",
      symbol,
      quantity: fromAmount.toFixed(tokenPrecision, Decimal.ROUND_DOWN),
      price: limitPrice.toFixed(ENGINE_PRICE_PRECISION, Decimal.ROUND_DOWN),
    };
  }

  if (isSwapHiveAsset(options.fromAsset) && isEngineToken(options.toAsset)) {
    return {
      action: "buy",
      symbol,
      quantity: toAmount.toFixed(tokenPrecision, Decimal.ROUND_DOWN),
      price: limitPrice.toFixed(ENGINE_PRICE_PRECISION, Decimal.ROUND_UP),
    };
  }

  return null;
}
