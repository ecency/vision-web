import { bridgeRoutes, type BridgeEstimate, type BridgeSource } from "@/features/wallet/bridge-routes";

const ether = { symbol: "ETH", address: "0x" + "0".repeat(40), decimals: 18 };
const assets = {
  ETH: { ...ether, chainId: "evm:1" },
  Base: { ...ether, chainId: "evm:8453" },
  Arbitrum: { ...ether, chainId: "evm:42161" },
  Optimism: { ...ether, chainId: "evm:10" },
  SOL: { chainId: "solana:mainnet", symbol: "SOL", address: "1".repeat(32), decimals: 9 }
};

type Asset = (typeof assets)["ETH"];

function isSource(value: string | null): value is BridgeSource {
  return value !== null && Object.prototype.hasOwnProperty.call(bridgeRoutes, value);
}

function matches(token: Asset & { isNative: boolean; isVerified?: boolean }, expected: Asset) {
  // Native ETH can omit registry metadata. Keep explicit rejections and all asset checks.
  return token?.isNative === true &&
    (token.isVerified === true || (expected.symbol === "ETH" && token.isVerified === undefined)) &&
    token.chainId === expected.chainId && token.address === expected.address &&
    token.symbol === expected.symbol && token.decimals === expected.decimals;
}

function validUnits(value: unknown): value is string {
  return typeof value === "string" && /^[1-9]\d{0,29}$/.test(value);
}

function decimal(units: string, decimals: number) {
  const digits = units.padStart(decimals + 1, "0");
  return (digits.slice(0, -decimals) + "." + digits.slice(-decimals)).replace(/\.?0+$/, "");
}

const unavailable = () => new Response(null, { status: 502, headers: { "Cache-Control": "no-store" } });

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const from = params.get("from");
  if (params.size !== 1 || !isSource(from)) {
    return new Response(null, { status: 400 });
  }

  const route = bridgeRoutes[from];
  const source = assets[from];
  const destination = assets[route.destination];
  const [whole, fraction] = route.input.split(".");
  const amount = (whole + fraction.padEnd(source.decimals, "0")).replace(/^0+/, "");

  try {
    const response = await fetch("https://www.bitpont.com/api/v1/agent/bridge/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      // Background revalidation can return an expired quote on the first request after idle.
      cache: "no-store",
      body: JSON.stringify({
        sourceChain: source.chainId, destinationChain: destination.chainId,
        from: source.address, to: destination.address, amount, slippageBps: 50
      })
    });
    if (!response.ok) return unavailable();

    const { resource, state, data } = await response.json();
    const fee = data?.fee;
    const extra = data?.additionalSourceFee;
    const now = Date.now();
    if (
      resource !== "agent.bridgeQuote" || state !== "available" ||
      data?.reviewUrl !== route.path || data.amount !== amount ||
      data.executable !== false || data.submitted !== false ||
      !matches(data.source, source) || !matches(data.destination, destination) ||
      !validUnits(data.outAmount) || !validUnits(data.minOut) ||
      BigInt(data.minOut) > BigInt(data.outAmount) ||
      !Number.isSafeInteger(data.expiresAt) || data.expiresAt <= now + 5000 ||
      data.expiresAt > now + 60000 ||
      fee?.state !== "quoted" || fee.basis !== "source-input" || fee.bps !== 40 ||
      fee.chainId !== source.chainId || fee.sourceAsset !== source.address ||
      fee.expectedBaseUnits !== (BigInt(amount) * 40n / 10000n).toString() ||
      (extra != null && (extra.symbol !== source.symbol ||
        extra.decimals !== source.decimals || !validUnits(extra.amount)))
    ) return unavailable();

    // A valid but flagged quote must never expose amounts or a review action.
    if (data.warning === "estimated-value-loss") {
      return Response.json({ warning: "estimated-value-loss" }, {
        status: 422, headers: { "Cache-Control": "no-store" }
      });
    }
    if (data.warning != null) return unavailable();

    const result: BridgeEstimate = {
      estimate: decimal(data.outAmount, destination.decimals),
      minimum: decimal(data.minOut, destination.decimals),
      fee: decimal(fee.expectedBaseUnits, source.decimals),
      extra: extra == null ? null : decimal(extra.amount, source.decimals),
      expiresAt: data.expiresAt
    };
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return unavailable();
  }
}
