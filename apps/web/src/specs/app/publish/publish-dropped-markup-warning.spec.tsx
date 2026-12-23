import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { PublishDroppedMarkupWarning } from "@/app/publish/_components/publish-dropped-markup-warning";

it("the warning links to the classic editor and can be closed", async () => {
  localStorage.setItem("ecency_pub_onboarding_passed", "false");
  const onHide = vi.fn();
  const props = { onHide, classicHref: "/draft/d1" };
  const { rerender } = render(<PublishDroppedMarkupWarning {...props} show={false} />);
  expect(screen.queryByText("publish.dropped-markup.title")).toBeNull();

  rerender(<PublishDroppedMarkupWarning {...props} show={true} />);
  expect(await screen.findByText("publish.dropped-markup.content")).toBeInTheDocument();
  expect(screen.getByText("publish.back-to-old").closest("a")).toHaveAttribute("href", "/draft/d1");
  fireEvent.click(screen.getByText("publish.dropped-markup.continue"));
  expect(onHide).toHaveBeenCalledTimes(1);
});
