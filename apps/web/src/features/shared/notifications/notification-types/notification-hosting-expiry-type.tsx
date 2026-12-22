import React, { ReactElement } from "react";
import i18next from "i18next";
import Link from "next/link";
import { ApiHostingExpiryNotification } from "@/entities";
import { dateToFormatted } from "@/utils/parse-date";

interface Props {
  sourceLink: ReactElement;
  notification: ApiHostingExpiryNotification;
  afterClick: () => void;
  openLinksInNewTab?: boolean;
}

export function NotificationHostingExpiryType({
  sourceLink,
  notification: { stage, blog, expires_at, offline_at },
  afterClick,
  openLinksInNewTab
}: Props) {
  const date = dateToFormatted(stage === "expiring" ? expires_at : offline_at, "LL");
  const text =
    stage === "expiring"
      ? i18next.t("notifications.hosting-expiring", { blog, date })
      : stage === "offline_soon"
        ? i18next.t("notifications.hosting-offline-soon", { blog, date })
        : i18next.t("notifications.hosting-expired", { blog, date });

  return (
    <div className="item-content">
      <div className="first-line">
        {sourceLink}
        <Link href="/hosting" target={openLinksInNewTab ? "_blank" : undefined} onClick={afterClick}>
          <span className="item-action">{text}</span>
        </Link>
      </div>
    </div>
  );
}
