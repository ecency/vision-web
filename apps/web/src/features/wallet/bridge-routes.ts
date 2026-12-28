// Only native pairs, with fixed amounts so the preview never needs wallet data.
export const bridgeRoutes = {
  ETH: {
    destination: "SOL",
    input: "0.025",
    path: "/bridge/ethereum/eth/solana/sol/"
  },
  SOL: {
    destination: "ETH",
    input: "0.5",
    path: "/bridge/solana/sol/ethereum/eth/"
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
