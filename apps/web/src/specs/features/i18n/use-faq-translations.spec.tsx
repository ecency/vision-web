import "@testing-library/jest-dom";
import React from "react";
import { act, waitFor } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";

const faq = vi.hoisted(() => ({ isLoaded: true }));
vi.mock("@/features/i18n/faq", () => ({
  isFaqLoaded: () => faq.isLoaded,
  ensureFaqLoaded: async () => void (faq.isLoaded = true)
}));

import { useFaqTranslations } from "@/features/i18n/use-faq-translations";

function Help() {
  return <div>{useFaqTranslations() ? <p>the article</p> : null}</div>;
}

// The server keeps the articles that it loaded for somebody else's help page.
it("renders the same on both sides when only the server has the articles already", async () => {
  const container = document.body.appendChild(document.createElement("div"));
  container.innerHTML = renderToString(<Help />);
  faq.isLoaded = false;
  const mismatch = vi.fn();
  await act(async () => void hydrateRoot(container, <Help />, { onRecoverableError: mismatch }));
  await waitFor(() => expect(container).toHaveTextContent("the article"));
  expect(mismatch).not.toHaveBeenCalled();
});
