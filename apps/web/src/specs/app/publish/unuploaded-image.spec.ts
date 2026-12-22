import { describe, expect, it } from "vitest";
import { hasUnuploadedImage } from "@/app/publish/_utils/unuploaded-image";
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

  it("still sees a pasted image next to code", () => {
    expect(hasUnuploadedImage(`\`a\`\n\n![](${BLOB})\n\n\`b\``)).toBe(true);
    expect(hasUnuploadedImage(`\`\`\`\nx\n\`\`\`\n![](${BLOB})`)).toBe(true);
  });
});
