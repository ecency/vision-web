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

import { renderPostBody } from "@ecency/render-helper";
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

  it.each([
    ["<center>", "</center>"],
    ["<center>\n\n", "\n\n</center>"],
    ['<p style="text-align: center">', "</p>"],
    ['<p data-align="center">', "</p>"]
  ])("keeps both videos between %j and %j", async (open, close) => {
    const [one, two] = [
      "https://www.youtube.com/watch?v=aaaaaaaaaaa",
      "https://www.youtube.com/watch?v=bbbbbbbbbbb"
    ];
    const out = await edited(
      `${open}<a href="${one}"><img src="${A}"></a> <a href="${two}"><img src="${B}"></a>${close}\n\ntext`
    );
    expect(out).toContain("aaaaaaaaaaa");
    expect(out).toContain("bbbbbbbbbbb");
  });

  it("names the side of a picture once, or it is made narrower twice", async () => {
    const body = `<div class="pull-right"><img src="${A}" alt="" /></div>`;
    expect((await edited(`${body}\n\ntext`)).startsWith(body)).toBe(true);
  });

  it("a side picture that is centred leaves its side", async () => {
    const out = await edited(`<center><img src="${A}" class="pull-left"></center>\n\ntext`);
    expect(out).toMatch(/^<center><img [^>]*><\/center>/);
    expect(out).not.toContain("pull-left");
  });

  it("a long last line of tildes is read in time", () => {
    const start = performance.now();
    hasMarkupTheEditorDrops("~".repeat(60_000));
    expect(performance.now() - start).toBeLessThan(500);
  });

  it("keeps the side a line in a centred block has of its own", async () => {
    const out = await edited(
      '<center><p data-align="right">Right</p><p>Middle</p></center>\n\ntext'
    );
    expect(out).toMatch(/<p [^>]*data-align="right"[^>]*>Right<\/p>/);
    expect(out).toMatch(/<p [^>]*data-align="center"[^>]*>Middle<\/p>/);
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
    expect(out).toContain(`<div class="pull-left"><img src="${A}" alt="" /></div>`);
    expect(out).toContain("Caption left");
  });

  it("keeps a side picture apart from words that stand beside it in the block", async () => {
    const out = await edited(
      `<div class="pull-left">before <img src="${A}"/> <b>after</b><h3>Head</h3>end</div>\n\ntext`
    );
    expect(out).toMatch(
      /before\s*\n\n<div class="pull-left"><img [^>]*><\/div>\n\n\s*\*\*after\*\*\s*\n\n### Head\n\nend\n\ntext/
    );
  });

  it("does not join two side blocks that follow each other", async () => {
    const out = await edited(
      '<div class="pull-left">one</div><div class="pull-right">two</div>\n\ntext'
    );
    expect(out).toMatch(/^one\n\ntwo\n\ntext/);
  });

  const shown = (body: string) =>
    new DOMParser().parseFromString(renderPostBody(body, false) as string, "text/html").body;

  it.each([
    [
      "on the next line",
      `<div class="pull-left">\n\n![](${A})\n*caption* [src](https://s.com/x)\n\n</div>\n\ntext`
    ],
    [
      "after a break",
      `<div class="pull-right"><img src="${A}"/><br/><em>caption</em> <a href="https://s.com/x">src</a></div>\n\ntext`
    ]
  ])("shows the caption %s of a side picture as text, not as markdown", async (_where, body) => {
    const first = await edited(body);
    for (const out of [first, await edited(first)]) {
      const page = shown(out);
      expect(page.querySelector("em")?.textContent).toBe("caption");
      expect(
        page.querySelector('a[href="https://s.com/x"], a[data-href="https://s.com/x"]')
      ).not.toBeNull();
      expect(page.textContent).not.toMatch(/[_*\\]caption|\]\(/);
    }
  });

  it.each([
    [
      "a caption",
      "<center>https://www.youtube.com/watch?v=abcdefghijk<br/>caption here</center>",
      ["caption here"]
    ],
    [
      "the words around it",
      "<center>Watch my [video](https://www.youtube.com/watch?v=abcdefghijk) and [other](https://s.com/x)</center>",
      ["Watch my", "https://s.com/x"]
    ],
    [
      "a picture",
      `<center>https://www.loom.com/share/0123456789abcdef0123456789abcdef\n\n![](${A})</center>`,
      [A]
    ]
  ])("keeps a centred video and %s", async (_what, body, parts) => {
    const out = await edited(body);
    expect(out).toMatch(/youtube\.com|loom\.com/);
    for (const part of parts) expect(out).toContain(part);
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

it("a run of backticks is looked at once", () => {
  const start = performance.now();
  hasMarkupTheEditorDrops("`".repeat(60_000));
  hasMarkupTheEditorDrops(`${"`".repeat(30_000)}a`);
  expect(performance.now() - start).toBeLessThan(500);
});

describe("withHiddenLinesOf", () => {
  const pin = "[//]:# (!worldmappin 1.000000 lat 2.000000 long Paris d3scr)";

  it("puts the lines no reader sees back at the end", () => {
    expect(withHiddenLinesOf(`Text\n\n${pin}`, "Text, better")).toBe(`Text, better\n\n${pin}`);
  });

  it("adds nothing that is there, and nothing out of a code block", () => {
    expect(withHiddenLinesOf(`Text\n\n${pin}`, `New\n\n${pin}`)).toBe(`New\n\n${pin}`);
    expect(withHiddenLinesOf("Text", "New")).toBe("New");
    // A longer fence is not closed by a shorter one in it.
    const sample = `\`\`\`\`\n\`\`\`\na\n\`\`\`\n${pin}\n\`\`\`\``;
    expect(withHiddenLinesOf(sample, "New")).toBe("New");
    expect(hasMarkupTheEditorDrops(sample.replace(pin, "H<sub>2</sub>O"))).toBe(false);
    for (const line of ['[//]: # "note"', "  [//]:  # (note)", "[comment]: <> 'note'"]) {
      expect(withHiddenLinesOf(`Old\n\n${line}`, "New")).toBe(`New\n\n${line.trim()}`);
    }
    expect(withHiddenLinesOf(`- \`\`\`\n  ${pin}\n  \`\`\``, "New")).toBe("New");
    expect(withHiddenLinesOf(`<div>\n${pin}\n</div>`, "New")).toBe("New");
    for (const shown of [`Write \`${pin}\` so.`, `- \`\`\`\n  ${pin}\n  \`\`\``])
      expect(withHiddenLinesOf(`${shown}\n\n${pin}`, "New")).toBe(`New\n\n${pin}`);
    // One line of code is not a fence, and does not hide what follows.
    expect(withHiddenLinesOf(`\`\`\`a\`\`\`\n\n${pin}`, "New")).toBe(`New\n\n${pin}`);
    // The same line in an example does not stand for the real one.
    const example = `\`\`\`\n${pin}\n\`\`\``;
    expect(withHiddenLinesOf(`${example}\n\n${pin}`, example)).toBe(`${example}\n\n${pin}`);
    expect(withHiddenLinesOf(`\`\`\`\n${pin}\n\`\`\``, "New")).toBe("New");
  });

  it.each(["[//]: # (a note)", "[comment]: # (a note)", "[//]:# (see `x` here)"])(
    "keeps %s as it is",
    (line) => expect(withHiddenLinesOf(`text\n\n${line}`, "new")).toBe(`new\n\n${line}`)
  );
});

describe("the text of a picture", () => {
  it.each(['The "old" bridge', "Tom & Jerry", "a < b > c", "&lt;b&gt; & &quot;"])(
    "%s stays the text of the picture",
    async (caption) => {
      const picture = document.createElement("img");
      picture.src = A;
      picture.alt = caption;

      const out = await edited(`${picture.outerHTML}\n\ntext`);

      for (const html of [out, await edited(out)]) {
        const doc = new DOMParser().parseFromString(renderPostBody(html, false), "text/html");
        expect(doc.querySelector("img")?.getAttribute("alt")).toBe(caption);
        expect(doc.body.textContent?.trim()).toMatch(/^text( typed)+$/);
      }
    }
  );

  it("keeps an address with parameters as it is", async () => {
    const address = `${A}?format=match&mode=fit`;
    expect(await edited(`![](${address})\n\ntext`)).toContain(`src="${address}"`);
  });
});

it("a text said to be at the left is plain markdown", async () => {
  const out = await edited('<h2 style="text-align: left" data-align="left">Head</h2>\n\ntext');
  expect(out).toContain("Head\n----");
});

describe("a paste into a code block", () => {
  async function pasted(text: string) {
    publishState.content = "```\nfirst\n```";
    const { result } = renderHook(() => usePublishEditor(() => undefined));
    await waitFor(() => expect(result.current.editor?.isEmpty).toBe(false));
    const editor = result.current.editor!;
    const event = Object.assign(new Event("paste", { cancelable: true }), {
      clipboardData: { files: [], getData: () => text }
    });
    act(() => {
      editor.commands.focus("end");
      editor.view.pasteText(text, event as unknown as ClipboardEvent);
    });
    return editor.getText();
  }

  it.each([
    " _3_ # x\n  indented",
    "<b>bold</b>",
    "https://example.com/a.png",
    "https://example.com/page"
  ])("%j goes in as it was copied", async (text) => {
    // A code block that was loaded ends with a line break.
    expect(await pasted(text)).toBe(`first\n${text}`);
  });
});
