"use client";

import defaults from "@/defaults";
import { PurchaseQrTypes } from "@/features/shared/purchase-qr/purchase-qr-types";
import { SearchByUsername } from "@/features/shared/search-by-username";
import { Alert } from "@ui/alert";
import { InputGroupCopyClipboard } from "@ui/input";
import i18next from "i18next";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import qrcode from "qrcode";
import { useCallback, useEffect, useRef, useState } from "react";
import { PurchaseTypes } from "./purchase-types";

interface Props {
  username?: string;
  queryType?: PurchaseTypes;
  queryProductId?: string;
}

export const PurchaseQrBuilder = ({ queryType, queryProductId, username: propUsername }: Props) => {
  const [username, setUsername] = useState(propUsername ?? "");
  const qrImgRef = useRef<HTMLImageElement | undefined>(undefined);
  const [isQrShow, setIsQrShow] = useState(false);
  const [type, setType] = useState(PurchaseTypes.BOOST);
  const [pointsValue, setPointsValue] = useState("999points");
  const searchParams = useSearchParams();

  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // Sync prop username when it arrives (e.g. from parent useEffect reading URL params)
  useEffect(() => {
    if (propUsername && propUsername !== username) {
      setUsername(propUsername);
    }
  }, [propUsername]);

  useEffect(() => {
    if (queryType) {
      setType(queryType);
    }
  }, [queryType]);

  useEffect(() => {
    if (queryProductId) {
      setPointsValue(queryProductId);
    }
  }, [queryProductId]);

  const getURL = useCallback(() => {
    const url = new URL(defaults.base);
    url.pathname = "purchase";

    const params = new URLSearchParams(searchParams ?? "");
    params.set("username", username);
    params.set("type", type);
    params.set("product_id", pointsValue);
    url.search = params.toString();
    return url.toString();
  }, [pointsValue, searchParams, type, username]);
  const url = getURL();

  useEffect(() => {
    // The code on screen is for the previous name or product until the new one is ready.
    setIsQrShow(false);
    if (!username) return;

    // A code that is ready late must not replace the one of a newer name.
    let isCurrent = true;
    qrcode.toDataURL(url, { width: 300 }).then((src) => {
      if (!isCurrent || !qrImgRef.current) return;
      qrImgRef.current.src = src;
      setIsQrShow(true);
    });
    return () => {
      isCurrent = false;
    };
  }, [username, url]);

  return (
    <div className="grid grid-cols-1 md:grid-cols-2">
      <div className="flex flex-col gap-2 md:gap-4">
        <div>
          {isQrShow ? i18next.t("purchase-qr.scan-code") : i18next.t("purchase-qr.select-user")}
        </div>
        <SearchByUsername
          username={username}
          setUsername={setUsername}
        />
        {type === PurchaseTypes.POINTS && (
          <PurchaseQrTypes value={pointsValue} setValue={(v: string) => setPointsValue(v)} />
        )}
        {isQrShow && <InputGroupCopyClipboard value={url} />}
        {type === PurchaseTypes.BOOST && isQrShow && (
          <Alert>{i18next.t("purchase-qr.boost-info")}</Alert>
        )}
      </div>
      <div className="flex flex-col items-center">
        <div className="w-[240px] h-[240px] border rounded-xl overflow-hidden border-[--border-color] my-4">
          <Image
            width={240}
            height={240}
            ref={qrImgRef as any}
            alt="Boost QR Code"
            src=""
            style={{ display: isQrShow ? "block" : "none" }}
          />
        </div>
      </div>
    </div>
  );
};
