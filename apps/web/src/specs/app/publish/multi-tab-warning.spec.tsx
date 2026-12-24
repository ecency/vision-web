import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { PublishMultiTabWarning } from "@/app/publish/_components/publish-multi-tab-warning";
import * as ls from "@/utils/local-storage";

it("a draft that is loaded again is taken as the server has it", () => {
  // jsdom reports the change of the page as not implemented.
  vi.spyOn(console, "error").mockImplementation(() => {});
  const save = { id: "s", tabId: "other", at: Date.now(), text: "9:9", isPending: true };
  ls.set("draft-tab-saves", { d1: save, d2: save });
  render(
    <PublishMultiTabWarning
      isActiveTab={false}
      isOutdated={true}
      draftId="d1"
      onKeepThisVersion={vi.fn()}
    />
  );
  fireEvent.click(screen.getByText("publish.outdated-tab.load"));
  expect(ls.get("draft-tab-saves")).toEqual({ d1: { ...save, isPending: false }, d2: save });
});
