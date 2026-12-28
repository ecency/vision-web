import { getAccountWalletAssetInfoQueryOptions } from "@ecency/sdk";
import {
  getAllTokensListQueryOptions
} from "@ecency/sdk/wallets";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import Image from "next/image";
import { proxifyImageSrc } from "@ecency/render-helper";
import { getSizedTokenLogo, TOKEN_LOGOS_MAP } from "../consts";
import { getLayer2TokenIcon } from "../utils/get-layer2-token-icon";
import { sanitizeWalletUsername } from "../utils/sanitize-username";

export function useGetTokenLogoImage(username: string, token: string) {
  const sanitizedUsername = useMemo(
    () => sanitizeWalletUsername(username),
    [username]
  );

  const { data: allTokens } = useQuery(
    getAllTokensListQueryOptions(sanitizedUsername)
  );

  const { data } = useQuery(
    getAccountWalletAssetInfoQueryOptions(
      sanitizedUsername,
      (token as string)?.toUpperCase()
    )
  );

  return useMemo(() => {
    const key = token?.toUpperCase();
    const icon = getLayer2TokenIcon(
      allTokens?.layer2?.find(({ symbol }) => symbol === key)?.metadata
    );
    if (icon) {
      return (
        <Image
          alt=""
          src={proxifyImageSrc(icon, 32, 32, "match")}
          width={32}
          height={32}
          className="rounded-lg p-1 object-cover min-w-[32px] max-w-[32px] h-[32px] border border-[--border-color]"
        />
      );
    }
    // Also for a balance that nobody could read, or of nobody yet. A token without a picture gets none:
    // the one of Ecency is that of the Points.
    if ((data || allTokens) && key in TOKEN_LOGOS_MAP) {
      return getSizedTokenLogo(key, 36);
    }
  }, [allTokens, data, token]);
}
