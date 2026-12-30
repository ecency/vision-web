"use client";

import { useActiveAccount } from "@/core/hooks/use-active-account";

import Image from "next/image";
import i18next from "i18next";
import Link from "next/link";
import { NsfwSignupMessage } from "@/features/i18n/nsfw-signup-message";
import React from "react";
import { useGlobalStore } from "@/core/global-store";
import { Entry } from "@/entities";
import { EcencyClientServerBridge } from "@/core/client-server-bridge";
import { hasNsfwTag } from "@/utils/nsfw-detection";
import { EntryListItemContext } from "@/features/shared/entry-list-item/entry-list-item-context";

interface Props {
  entry: Entry;
}

export function EntryListItemNsfwContent({ entry }: Props) {
  const globalNsfw = useGlobalStore((s) => s.nsfw);
  const { activeUser } = useActiveAccount();

  const { showNsfw, setShowNsfw } = EcencyClientServerBridge.useSafeContext(EntryListItemContext);

  const nsfw = hasNsfwTag(entry, entry.original_entry);

  return nsfw && !showNsfw && !globalNsfw ? (
    <>
      <div className="item-image item-image-nsfw">
        <Image
          width={600}
          height={600}
          className="w-full"
          src="/assets/nsfw.png"
          alt={entry.title}
        />
      </div>
      <div className="item-summary">
        <div className="item-nsfw">
          <span className="nsfw-badge">NSFW</span>
        </div>
        <div className="item-nsfw-options">
          <a
            href="#"
            onClick={(e) => {
              e.preventDefault();
              setShowNsfw(true);
            }}
          >
            {i18next.t("nsfw.reveal")}
          </a>{" "}
          {i18next.t("g.or").toLowerCase()}{" "}
          {activeUser && (
            <>
              {i18next.t("nsfw.settings-1")}{" "}
              <Link href={`/@${activeUser.username}/settings`}>{i18next.t("nsfw.settings-2")}</Link>
              {"."}
            </>
          )}
          {!activeUser && (
            <>
              <NsfwSignupMessage />
              {"."}
            </>
          )}
        </div>
      </div>
    </>
  ) : (
    <></>
  );
}
