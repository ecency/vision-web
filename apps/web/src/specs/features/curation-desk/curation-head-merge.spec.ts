import { describe, expect, it } from "vitest";
import { mergeHeadPage } from "@/features/curation-desk/curation-head-merge";

const T0 = Date.parse("2026-12-20T00:00:00Z");
const row = (post_id: number) =>
  ({
    post_id,
    created: new Date(T0 + post_id * 60_000).toISOString(),
    _cursor: `after-${post_id}`
  }) as any;
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => row(from + i));
const page = (from: number, to: number, next: string | null = `after-${to}`) =>
  ({ items: from > to ? [] : range(from, to), next_cursor: next }) as any;
const loaded = (...pages: any[]) => ({
  pages,
  pageParams: [undefined, ...pages.slice(0, -1).map((p) => p.next_cursor)]
});
const shape = (data: any) =>
  data.pages.map((p: any) => [p.items[0]?.post_id, p.items[p.items.length - 1]?.post_id]);

describe("the queue after a refresh of its first page", () => {
  // Oldest first: rows leave at the head, new posts join at the end.
  it("drops a later page that has nothing left, so the list goes on from the refreshed one", () => {
    const data = loaded(page(1, 25), page(26, 40, null));
    const merged = mergeHeadPage(data, page(20, 44), "queue")!;
    expect(shape(merged)).toEqual([[20, 44]]);
    expect(merged.pages[0].next_cursor).toBe("after-44");
    expect(merged.pageParams).toEqual([undefined]);
  });

  it("asks again after the last row once the end was reached", () => {
    const data = loaded(page(1, 25), page(26, 40, null));
    const merged = mergeHeadPage(data, page(3, 27), "queue")!;
    expect(shape(merged)).toEqual([
      [3, 27],
      [28, 40]
    ]);
    expect(merged.pages[1].next_cursor).toBe("after-40");
    expect(merged.pageParams).toEqual([undefined, "after-25"]);
  });

  it("asks again when the first page did not change either", () => {
    const data = loaded(page(1, 25), page(26, 40, null));
    const merged = mergeHeadPage(data, page(1, 25), "queue")!;
    expect(merged.pages[1].next_cursor).toBe("after-40");
    // The rows are the same objects: nothing on screen is drawn again.
    expect(merged.pages[1].items).toBe(data.pages[1].items);
  });

  it("goes on when the same rows are no longer the last ones", () => {
    const data = loaded(page(1, 25, null));
    const merged = mergeHeadPage(data, { ...data.pages[0], next_cursor: "after-25" }, "queue")!;
    expect(merged.pages[0].next_cursor).toBe("after-25");
  });

  it("goes on behind the rows it kept, when only the first page is loaded", () => {
    // Two new posts pushed the last two rows out of the refreshed page.
    const newest = {
      pages: [{ items: range(26, 50).reverse(), next_cursor: "after-26" }],
      pageParams: [undefined]
    } as any;
    const grown = { items: range(28, 52).reverse(), next_cursor: "after-28" } as any;
    const merged = mergeHeadPage(newest, grown, "newest")!;
    expect(shape(merged)).toEqual([[52, 26]]);
    expect(merged.pages[0].next_cursor).toBe("after-26");
  });

  it("drops what was loaded behind the refreshed page when the server has nothing there", () => {
    const data = loaded(page(1, 25), page(26, 40, null));
    const merged = mergeHeadPage(data, page(5, 20, null), "queue")!;
    expect(shape(merged)).toEqual([[5, 20]]);
    expect(merged.pages[0].next_cursor).toBeNull();
  });

  it("leaves the end alone where new posts join at the top, and where more is known to follow", () => {
    const newest = {
      pages: [
        { items: range(26, 50).reverse(), next_cursor: "after-26" },
        { items: range(1, 25).reverse(), next_cursor: null }
      ],
      pageParams: [undefined, "after-26"]
    } as any;
    expect(mergeHeadPage(newest, { ...newest.pages[0] }, "newest")).toBe(newest);

    const more = loaded(page(1, 25), page(26, 50));
    expect(mergeHeadPage(more, { ...more.pages[0] }, "queue")).toBe(more);
  });
});
