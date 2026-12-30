import { useQuery } from "@tanstack/react-query";
import { getPollQueryOptions } from "@ecency/sdk";
import { Entry } from "@/entities";

export function useGetPollDetailsQuery(
  entry?: Entry,
  options?: Pick<ReturnType<typeof getPollQueryOptions>, "retry" | "refetchInterval">
) {
  return useQuery({
    ...getPollQueryOptions(entry?.author, entry?.permlink),
    refetchOnMount: false,
    ...options
  });
}
