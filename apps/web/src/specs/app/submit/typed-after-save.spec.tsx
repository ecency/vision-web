import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { takeTypedAfterSave, useTypedAfterSave } from "@/app/submit/_hooks/use-typed-after-save";

const draft = { _id: "d1", title: "Title", body: "First words." };
const openPage = (props: { title: string; body: string }) =>
  renderHook((post: { title: string; body: string }) => useTypedAfterSave(post), {
    initialProps: props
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
  expect(takeTypedAfterSave(draft)).toBe(draft);
});

it("a draft nobody typed in meanwhile is loaded as it is stored", () => {
  const page = openPage({ title: "Title ", body: "First words.\n" });
  act(() => page.result.current(draft));
  page.unmount();
  expect(takeTypedAfterSave(draft)).toBe(draft);
});

it("a page that made no draft hands nothing over", () => {
  openPage({ title: "Other", body: "Other" }).unmount();
  expect(takeTypedAfterSave(draft)).toBe(draft);
});
