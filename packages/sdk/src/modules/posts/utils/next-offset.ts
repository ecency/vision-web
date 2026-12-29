import type { WrappedResponse } from "@/modules/core/types";

/**
 * Where the next page of a list read by offset starts: behind the rows that are
 * there. A row that was deleted or added since the last page was read has moved
 * all rows behind it, so the offset of that page plus its size skips some or
 * gives one twice.
 */
export function nextOffset(pages: WrappedResponse<unknown>[]): number | undefined {
  if (!pages[pages.length - 1]?.pagination.has_next) {
    return undefined;
  }
  return pages.reduce((rows, page) => rows + page.data.length, 0);
}
