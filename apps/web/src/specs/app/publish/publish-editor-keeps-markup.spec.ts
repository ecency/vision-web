import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const publishState = vi.hoisted(() => ({ content: "", setContent: vi.fn() }));
vi.mock("@/app/publish/_hooks/use-publish-state", () => ({ usePublishState: () => publishState }));
vi.mock("@/app/publish/_hooks/use-publish-links-attach", () => ({
  usePublishLinksAttach: () => undefined
}));
vi.mock("@/app/publish/_hooks/use-editor-drag-drop", () => ({
  useEditorDragDrop: () => undefined
}));
vi.mock("@/app/publish/_editor-extensions", () => ({ PublishEditorImageViewer: () => null }));
vi.mock("@/features/shared", () => ({ error: vi.fn(), UserAvatar: () => null }));

import { usePublishEditor } from "@/app/publish/_hooks/use-publish-editor";
import { hasMarkupTheEditorDrops } from "@/app/publish/_utils/dropped-markup";
import { withHiddenLinesOf } from "@/app/publish/_utils/hidden-lines";

const A = "https://i.ecency.com/a.png";
const B = "https://i.ecency.com/b.png";

/** The body after the author typed one word at its end. */
async function edited(body: string): Promise<string> {
  publishState.content = body;
  publishState.setContent.mockClear();
  const { result } = renderHook(() => usePublishEditor(() => undefined));
  await waitFor(() => expect(result.current.editor?.isEmpty).toBe(false));
  act(() => {
    result.current.editor!.chain().focus("end").insertContent(" typed").run();
  });
  return publishState.setContent.mock.calls.at(-1)![0];
}

describe("a body that goes through the editor", () => {
  it("keeps every picture of a centred block", async () => {
    const out = await edited(`<center>![](${A})![](${B})</center>\n\nOutro`);
    expect(out).toContain(A);
    expect(out).toContain(B);
  });

  it("keeps the caption under a centred picture, centred", async () => {
    const out = await edited(
      `Intro\n\n<center>\n\n![](${A})\n\n*Photo by me*\n\n</center>\n\nOutro`
    );
    expect(out).toContain(`<center><img src="${A}" alt=""></center>`);
    expect(out).toMatch(/<p [^>]*data-align="center"[^>]*><em>Photo by me<\/em><\/p>/);
    expect(out.indexOf("Photo by me")).toBeLessThan(out.indexOf("Outro"));
  });

  it("keeps a centred line and a centred heading centred", async () => {
    const out = await edited(
      "<center>One line</center>\n\n<center>\n\n# Title\n\n</center>\n\nnext"
    );
    expect(out).toMatch(/<p [^>]*data-align="center"[^>]*>One line<\/p>/);
    expect(out).toMatch(/<h1 [^>]*data-align="center"[^>]*>Title<\/h1>/);
  });

  it("keeps the text beside a picture, and the picture on its side", async () => {
    const out = await edited(
      `<div class="pull-left">\n\n![](${A})\n\nCaption left\n\n</div>\n\ntext`
    );
    expect(out).toContain(
      `<div class="pull-left"><img src="${A}" alt="" class="pull-left" /></div>`
    );
    expect(out).toContain("Caption left");
  });

  it("does not change what it wrote when it is loaded and edited again", async () => {
    const first = await edited(
      `<div class="pull-right"><img src="${A}" /></div>\n\n<center>![](${B})\n\nunder it</center>\n\nx`
    );
    const second = await edited(first);
    expect(second.replace(/ typed/g, "")).toBe(first.replace(/ typed/g, ""));
  });
});

describe("hasMarkupTheEditorDrops", () => {
  it.each([
    'a\n\n<iframe src="https://www.youtube.com/embed/abcdefghijk"></iframe>',
    "H<sub>2</sub>O",
    "x<SUP>2</SUP>",
    "<ins>added</ins>",
    "a note[^1]\n\n[^1]: at the end",
    "<details><summary>More</summary>text</details>",
    '<div class="text-justify">\n\nlong text\n\n</div>',
    '<div class="pull-left">\n\nEnglish column\n\n</div>'
  ])("is true for %j", (body) => expect(hasMarkupTheEditorDrops(body)).toBe(true));

  it.each([
    "",
    "plain **bold** ~~gone~~ [x](https://a.b)",
    "++added++, ==marked==, x^2^ and H~2~O stay as they are written",
    "nothing is noted here[^1]",
    `<center>![](${A})</center>`,
    `<div class="pull-left"><img src="${A}" /></div>`,
    "write `<iframe>` like this",
    "```\n<sub>x</sub>\n```",
    "<table><tr><td>1</td></tr></table>",
    "a < sub and b > c"
  ])("is false for %j", (body) => expect(hasMarkupTheEditorDrops(body)).toBe(false));
});

describe("withHiddenLinesOf", () => {
  const pin = "[//]:# (!worldmappin 1.000000 lat 2.000000 long Paris d3scr)";

  it("puts the lines no reader sees back at the end", () => {
    expect(withHiddenLinesOf(`Text\n\n${pin}`, "Text, better")).toBe(`Text, better\n\n${pin}`);
  });

  it("adds nothing that is there, and nothing out of a code block", () => {
    expect(withHiddenLinesOf(`Text\n\n${pin}`, `New\n\n${pin}`)).toBe(`New\n\n${pin}`);
    expect(withHiddenLinesOf("Text", "New")).toBe("New");
    expect(withHiddenLinesOf(`\`\`\`\n${pin}\n\`\`\``, "New")).toBe("New");
  });
});
