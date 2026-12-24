import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { PublishDroppedMarkupWarning } from "@/app/publish/_components/publish-dropped-markup-warning";
import { PublishOnboarding } from "@/app/publish/_components/publish-onboarding";

beforeEach(() => {
  localStorage.clear();
});

it("the warning waits for the welcome guide instead of opening behind it", async () => {
  render(
    <>
      <PublishOnboarding />
      <PublishDroppedMarkupWarning show={true} onHide={vi.fn()} classicHref="/x" />
    </>
  );
  expect(await screen.findByText("publish.get-started.title")).toBeTruthy();
  expect(screen.queryByText("publish.dropped-markup.title")).toBeNull();
  fireEvent.click(screen.getByText("publish.get-started.skip"));
  expect(await screen.findByText("publish.dropped-markup.title")).toBeTruthy();
});
