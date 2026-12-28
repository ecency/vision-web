import { describe, expect, it } from "vitest";
import { hasUnuploadedImage, withoutUploadLeftovers } from "@/app/publish/_utils/unuploaded-image";
import { markdownToHtml } from "@/features/tiptap-editor";

const BLOB = "blob:https://ecency.com/0f5e2c1a-7b7e-4f4e-9d3b-0a8d5a1e2b3c";

describe("hasUnuploadedImage", () => {
  // The markdown the editor itself writes, for a plain, a captioned and an aligned image.
  it.each([
    `<p>a <img src="${BLOB}"></p>`,
    `<p><img src="${BLOB}" alt="my [cat] photo"></p>`,
    `<p><img class="pull-left" src="${BLOB}"></p>`
  ])("sees a pasted image in %s", (html) => {
    expect(hasUnuploadedImage(markdownToHtml(html))).toBe(true);
  });

  it.each([
    undefined,
    "",
    "![](https://images.ecency.com/a.png)",
    `A tutorial about ${BLOB} addresses`,
    `Code:\n\n\`\`\`html\n<video src="${BLOB}"></video>\n\`\`\`\n\nEnd`,
    `Use \`<img src="${BLOB}">\` here`,
    `Code:\n\n    <img src="${BLOB}">\n\nEnd`,
    `Set src="${BLOB}" on the tag`
  ])("passes %s", (content) => {
    expect(hasUnuploadedImage(content)).toBe(false);
  });

  it("sees a pasted image inside a list", () => {
    expect(hasUnuploadedImage(`- a\n\n    ![](${BLOB})`)).toBe(true);
  });

  // What the toolbar of the classic editor writes while it uploads.
  it.each([
    "![Uploading IMG_1234.jpg #12]()\n\n",
    "Text ![Uploading my [cat] photo.png #7]() and more",
    "![Uploading Screenshot [2024](1).png #7]()",
    "![](https://i.ecency.com/a.png)\n![Uploading b.png #0]()"
  ])("sees an upload that is still running in %s", (content) => {
    expect(hasUnuploadedImage(content)).toBe(true);
  });

  it.each(["![Uploading it later](https://i.ecency.com/a.png)", "![Uploading]()"])(
    "passes %s",
    (content) => expect(hasUnuploadedImage(content)).toBe(false)
  );

  it("does not take code or text about it for an upload", () => {
    expect(hasUnuploadedImage("Shows `![Uploading a.png #1]()` meanwhile")).toBe(false);
    expect(hasUnuploadedImage("```\n![Uploading a.png #1]()\n```")).toBe(false);
  });

  it("leaves a code example next to such a leftover", () => {
    const example = "Shows `![Uploading a.png #1]()` meanwhile";
    expect(withoutUploadLeftovers(`${example}\n\n![Uploading b.png #2]()\n\nEnd`)).toBe(
      `${example}\n\nEnd`
    );
  });

  it("leaves what stands in front of such a leftover", () => {
    const line = "![Uploading example](https://i.ecency.com/complete.png) Keep these words";
    expect(withoutUploadLeftovers(`${line} ![Uploading next.png #2]()`)).toBe(`${line} `);
  });

  // Of an upload that ended with the page it was on.
  it("takes what an old upload left out of a stored text", () => {
    expect(withoutUploadLeftovers("One\n![Uploading a [b].png #1]()\n\nTwo ![Uploading c.png #22]()")).toBe(
      "One\nTwo "
    );
    for (const body of ["Plain", "![](https://i.ecency.com/a.png)\n\nb", "`![Uploading a.png #1]()`"]) {
      expect(withoutUploadLeftovers(body)).toBe(body);
    }
  });

  it("still sees a pasted image next to code", () => {
    expect(hasUnuploadedImage(`\`a\`\n\n![](${BLOB})\n\n\`b\``)).toBe(true);
    expect(hasUnuploadedImage(`\`\`\`\nx\n\`\`\`\n![](${BLOB})`)).toBe(true);
  });
});
