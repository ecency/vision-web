import { fireEvent, render, screen } from "@testing-library/react";
import i18next from "i18next";
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { ApiHostingExpiryNotification } from "@/entities";
import { NotificationHostingExpiryType } from "@/features/shared/notifications/notification-types/notification-hosting-expiry-type";

const show = (stage: ApiHostingExpiryNotification["stage"], afterClick = vi.fn()) => {
  const t = vi.spyOn(i18next, "t");
  render(
    <NotificationHostingExpiryType
      sourceLink={<span>@ecency</span>}
      afterClick={afterClick}
      notification={
        {
          type: "hosting_expiry",
          stage,
          blog: "alice.blogs.ecency.com",
          expires_at: "2027-06-10T12:00:00+00:00",
          offline_at: "2027-06-24T12:00:00+00:00"
        } as ApiHostingExpiryNotification
      }
    />
  );
  const call = t.mock.calls.at(-1);
  t.mockRestore();
  return call;
};

describe("NotificationHostingExpiryType", () => {
  it.each([
    ["expiring", "notifications.hosting-expiring", "10"],
    ["expired", "notifications.hosting-expired", "24"],
    ["offline_soon", "notifications.hosting-offline-soon", "24"]
  ] as const)("%s names the blog and the day that matters", (stage, key, day) => {
    const call = show(stage)!;
    expect(call[0]).toBe(key);
    expect(call[1]).toMatchObject({ blog: "alice.blogs.ecency.com", date: expect.stringContaining(day) });
  });

  it("opens the hosting page", () => {
    const afterClick = vi.fn();
    show("expired", afterClick);
    const link = screen.getByRole("link");
    expect(link.getAttribute("href")).toBe("/hosting");
    link.addEventListener("click", (e) => e.preventDefault());
    fireEvent.click(link);
    expect(afterClick).toHaveBeenCalledOnce();
  });
});
