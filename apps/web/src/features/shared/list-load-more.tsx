import type { UseInfiniteQueryResult } from "@tanstack/react-query";
import { Button } from "@ui/button";
import i18next from "i18next";
import { ListLoadError } from "./list-load-error";

interface Props {
  list: Pick<
    UseInfiniteQueryResult,
    "hasNextPage" | "isFetchingNextPage" | "isFetchNextPageError" | "fetchNextPage"
  >;
}

/** Below the rows of a list that goes on. It says so when the next ones could not be loaded. */
export function ListLoadMore({ list }: Props) {
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = list;

  if (!hasNextPage) {
    return null;
  }
  if (isFetchNextPageError && !isFetchingNextPage) {
    return <ListLoadError isRest={true} onRetry={fetchNextPage} />;
  }
  return (
    <div className="flex justify-center my-4">
      <Button
        onClick={() => fetchNextPage()}
        disabled={isFetchingNextPage}
        isLoading={isFetchingNextPage}
      >
        {i18next.t(isFetchingNextPage ? "g.loading" : "g.load-more")}
      </Button>
    </div>
  );
}
