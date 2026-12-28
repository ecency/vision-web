import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { takeTypedAfterSave, useTypedAfterSave } from "@/app/submit/_hooks/use-typed-after-save";

const draft = {
  _id: "d1",
  title: "Title",
  body: "First words.",
  tags: "tea",
  // An empty field is stored as the summary of the text.
  meta: { description: "First words.", rewardType: "sp" }
};
type Typed = { title: string; body: string; tags?: string; description?: string };
const openPage = (props: Typed) =>
  renderHook(
    ({ tags = "tea", description = "", ...post }: Typed) =>
      useTypedAfterSave({ ...post, tags, description }),
    { initialProps: props }
  );

it("a picture that was still on its way to the server does not go along: nothing takes its place", () => {
  const picture = "![Uploading a.png #7]()\n\n";
  const page = openPage({ title: "Title", body: "First words." });
  act(() => page.result.current(draft));
  page.rerender({ title: "Title", body: `First words.\n${picture}` });
  page.unmount();
  expect(takeTypedAfterSave(draft).body).toBe("First words.\n");
  expect(takeTypedAfterSave({ ...draft, body: `${picture}First words.` }).body).toBe("First words.");
});

it("what was typed while the first save was running goes along to the page of the draft", () => {
  const page = openPage({ title: "Title", body: "First words." });
  page.rerender({ title: "Title", body: "First words. And more." });
  act(() => page.result.current(draft));
  page.rerender({ title: "Title", body: "First words. And more, and more." });
  page.unmount();
  expect(takeTypedAfterSave(draft)).toMatchObject({
    _id: "d1",
    title: "Title",
    body: "First words. And more, and more."
  });
  // Once: later the draft is what the server has.
  expect(takeTypedAfterSave(draft)).toEqual(draft);
});

it("a draft nobody typed in meanwhile is loaded as it is stored", () => {
  const page = openPage({ title: "Title ", body: "First words.\n" });
  act(() => page.result.current(draft));
  page.unmount();
  expect(takeTypedAfterSave(draft)).toEqual(draft);
});

it("a page that made no draft hands nothing over", () => {
  openPage({ title: "Other", body: "Other" }).unmount();
  expect(takeTypedAfterSave(draft)).toEqual(draft);
});

it("tags and an own description go along, a summary does not become one", () => {
  const page = openPage({ title: "Title", body: "First words." });
  act(() => page.result.current(draft));
  page.rerender({ title: "Title", body: "First words.", tags: "tea river", description: "Mine" });
  page.unmount();
  expect(takeTypedAfterSave(draft)).toMatchObject({
    tags: "tea river",
    meta: { description: "Mine", rewardType: "sp" }
  });

  const other = openPage({ title: "Title", body: "First words." });
  act(() => other.result.current(draft));
  other.rerender({ title: "Title", body: "First words. And many more." });
  other.unmount();
  expect(takeTypedAfterSave(draft).meta.description).toBe("");
});

it("an own description that was deleted while the save was running stays deleted", () => {
  const stored = { ...draft, meta: { ...draft.meta, description: "My words." } };
  const page = openPage({ title: "Title", body: "First words.", description: "My words." });
  act(() => page.result.current(stored));
  page.rerender({ title: "Title", body: "First words.", description: "" });
  page.unmount();
  expect(takeTypedAfterSave(stored).meta.description).toBe("");
});
