"use client";

import type { Operation } from "@ecency/sdk";
import { useEffect, useState } from "react";
import { onUnsettledSigning } from "./unsettled-signing";

/**
 * Whether one of these requests is still waited for here. One that was handed off never answers
 * this page, so only a request sent after the last hand-off of its operation counts.
 */
export function useSigningHere(
  isMine: (operation: Operation) => boolean,
  ...requests: { isPending: boolean; submittedAt: number }[]
): boolean {
  const [handedOffAt, setHandedOffAt] = useState(0);
  useEffect(() =>
    onUnsettledSigning((operations) => {
      if (operations.some(isMine)) setHandedOffAt(Date.now());
    })
  );
  return requests.some((request) => request.isPending && request.submittedAt > handedOffAt);
}
