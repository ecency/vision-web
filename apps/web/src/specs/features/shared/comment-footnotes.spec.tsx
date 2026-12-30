import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderPostBody } from "@ecency/render-helper";
import type { Entry } from "@/entities";
import { mockEntry } from "@/specs/test-utils";

vi.mock("@/features/shared", async () => ({
  PostContentRenderer: (
    await vi.importActual<Record<string, any>>("@/features/shared/post-content-renderer")
  ).PostContentRenderer
}));
// setup-any-spec stubs the barrel; the real renderer is what writes the ids.
vi.mock("@/features/post-renderer", async () => ({
  EcencyRenderer: (
    await vi.importActual<Record<string, any>>("@/features/post-renderer/components/ecency-renderer")
  ).EcencyRenderer
}));

import { DiscussionItemBody } from "@/features/shared/discussion/discussion-item-body";

const NOTE = "Text[^1]\n\n[^1]: note";
const comment = (permlink: string): Entry => mockEntry({ author: "foo.bar", permlink, body: NOTE });

describe("a footnote in a comment", () => {
  it("leads to its own text, not to the one of the post or of another comment", () => {
    const { container, rerender } = render(
      <>
        <article dangerouslySetInnerHTML={{ __html: renderPostBody(NOTE, false) }} />
        <article>
          <DiscussionItemBody entry={comment("re-1")} isRawContent={false} />
        </article>
        <article>
          <DiscussionItemBody entry={comment("re-2")} isRawContent={false} />
        </article>
      </>
    );
    const texts = Array.from(container.querySelectorAll("article"));
    for (const text of texts) {
      const links = Array.from(text.querySelectorAll('a[href^="#"]'));
      expect(links.length).toBeGreaterThan(0);
      for (const link of links) {
        const target = document.getElementById(link.getAttribute("href")!.slice(1));
        expect(target && text.contains(target)).toBe(true);
      }
    }

    // The item of the list shows another comment.
    const idsBefore = Array.from(texts[1].querySelectorAll("[id]"), (el) => el.id);
    rerender(
      <>
        <article />
        <article>
          <DiscussionItemBody entry={comment("re-3")} isRawContent={false} />
        </article>
      </>
    );
    const ids = Array.from(container.querySelectorAll("article [id]"), (el) => el.id);
    expect(ids).toHaveLength(idsBefore.length);
    expect(ids.filter((id) => idsBefore.includes(id))).toEqual([]);
  });
});
