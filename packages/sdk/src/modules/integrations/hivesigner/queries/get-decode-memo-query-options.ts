import { queryOptions } from "@tanstack/react-query";
import hs from "hivesigner";

export function getDecodeMemoQueryOptions(
  username: string,
  memo: string,
  accessToken: string | undefined
) {
  return queryOptions({
    queryKey: ["integrations", "hivesigner", "decode-memo", username, memo],
    queryFn: async () => {
      if (!accessToken) {
        throw new Error("[SDK][Integrations][HiveSigner] – no access token to decode a memo with");
      }

      const hsClient = new hs.Client({
        accessToken,
      });
      return hsClient.decode(memo);
    },
  });
}
