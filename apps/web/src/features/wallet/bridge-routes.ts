// Only native pairs, with fixed amounts so the preview never needs wallet data.
export const bridgeRoutes = {
  ETH: {
    symbol: "ETH",
    destination: "SOL",
    input: "0.025",
    path: "/bridge/ethereum/eth/solana/sol/"
  },
  SOL: {
    symbol: "SOL",
    destination: "ETH",
    input: "0.5",
    path: "/bridge/solana/sol/ethereum/eth/"
  },
  Base: {
    symbol: "ETH",
    destination: "ETH",
    input: "0.5",
    path: "/bridge/base/eth/ethereum/eth/"
  },
  Arbitrum: {
    symbol: "ETH",
    destination: "ETH",
    input: "0.5",
    path: "/bridge/arbitrum/eth/ethereum/eth/"
  },
  Optimism: {
    symbol: "ETH",
    destination: "ETH",
    input: "0.5",
    path: "/bridge/optimism/eth/ethereum/eth/"
  }
} as const;

export type BridgeSource = keyof typeof bridgeRoutes;

export interface BridgeEstimate {
  estimate: string;
  minimum: string;
  fee: string;
  extra: string | null;
  expiresAt: number;
}
