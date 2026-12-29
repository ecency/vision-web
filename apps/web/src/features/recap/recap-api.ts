"use client";

import {
  getOwnerRecapRequest,
  getRecapQueryOptions,
  QueryKeys,
  type RecapApiError,
  setRecapVisibilityRequest
} from "@ecency/sdk";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { ensureValidToken } from "@/utils";

/**
 * Web wrappers over the SDK recap client. The owner's read and the hide switch
 * carry the session's HiveSigner code, taken through ensureValidToken so an
 * expired token is refreshed first rather than turning the call into a 401.
 */

/** Why the API has no recap for the owner, when that is what it answered; a failure has no reason. */
export const noRecapReason = (error: unknown) =>
  (error as Partial<RecapApiError> | null | undefined)?.reason;

/** The owner's own recap (with rewards and the hidden flag); off for anyone else. */
export function useOwnerRecap(year: number, username: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: QueryKeys.recap.owner(year, username),
    queryFn: async () => {
      const code = await ensureValidToken(username!);
      if (!code) throw new Error("no session");
      return getOwnerRecapRequest(code, year, username!);
    },
    enabled: enabled && !!username,
    staleTime: 60 * 1000,
    retry: (failures, error) => failures < 1 && !noRecapReason(error)
  });
}

/**
 * Hide or show the session account's recap of a year. A plain async call
 * rather than a mutation hook: the switch keeps its own saved and failed
 * state, and the caches it touches are updated here once the API confirms.
 */
export function useRecapVisibility(year: number, username: string) {
  const queryClient = useQueryClient();
  return useCallback(
    async (hidden: boolean) => {
      const code = await ensureValidToken(username);
      if (!code) throw new Error("no session");
      const result = await setRecapVisibilityRequest(code, year, hidden);
      queryClient.setQueryData(QueryKeys.recap.owner(year, username), (old: unknown) =>
        old && typeof old === "object" ? { ...old, hidden: result.hidden } : old
      );
      // The public answer changes too: a hidden recap now 404s for visitors.
      queryClient.invalidateQueries({ queryKey: getRecapQueryOptions(year, username).queryKey });
      return result;
    },
    [queryClient, year, username]
  );
}
