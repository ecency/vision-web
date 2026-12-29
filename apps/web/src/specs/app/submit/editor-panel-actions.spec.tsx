import { act, render, screen } from "@testing-library/react";
import React from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { EditorPanelActions } from "@/app/submit/_components/editor-panel-actions";

const actions = (getHasAdvanced: boolean) => (
  <EditorPanelActions
    editingEntry={null}
    editingDraft={null}
    setAdvanced={vi.fn()}
    getHasAdvanced={getHasAdvanced}
    advanced={false}
    onClear={vi.fn()}
  />
);
const mark = (root: ParentNode) => root.querySelector("#editor-advanced svg");

// The settings of a new post are kept in the browser, so the server knows nothing of them.
it("takes over the page of the server, and marks the kept settings then", async () => {
  const root = document.createElement("div");
  root.innerHTML = renderToString(actions(false));
  const onRecoverableError = vi.fn();

  await act(async () => void hydrateRoot(root, actions(true), { onRecoverableError }));

  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(mark(root)).not.toBeNull();
});

it("marks only settings that differ from the usual ones", () => {
  render(actions(false));
  expect(screen.getByText("submit.advanced")).toBeTruthy();
  expect(mark(document)).toBeNull();
});
