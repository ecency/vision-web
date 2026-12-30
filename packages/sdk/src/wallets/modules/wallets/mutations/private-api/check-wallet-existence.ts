import { ConfigManager } from "../../../../../index";
import { EcencyWalletCurrency } from "../../enums";
import { useMutation } from "@tanstack/react-query";

interface Payload {
  address: string;
  currency: EcencyWalletCurrency;
}

/** True when no account uses the address. Throws when that could not be found out. */
export function useCheckWalletExistence() {
  return useMutation({
    mutationKey: ["ecency-wallets", "check-wallet-existence"],
    mutationFn: async ({ address, currency }: Payload) => {
      const response = await fetch(
        `${ConfigManager.getValidatedBaseUrl()}/private-api/wallets-exist`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            address,
            token: currency,
          }),
        }
      );
      const data = response.ok ? await response.json() : undefined;
      if (!Array.isArray(data)) {
        throw new Error(`[SDK][Wallets] - the address could not be checked (${response.status})`);
      }
      return data.length === 0;
    },
  });
}
