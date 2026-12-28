"use client";

import { useDefaultBeneficiary } from "./use-default-beneficiary";
import { useSupportEcencyBeneficiary } from "./use-support-ecency-beneficiary";

/**
 * The shares the page itself puts on a post. For a component that stays through all steps of the
 * post: the community can be changed in the last one, too, and what the author removed must not
 * come back after it. `isOpen` once the post to work on is there.
 */
export function usePublishBeneficiaries(isOpen: boolean) {
  useDefaultBeneficiary();
  useSupportEcencyBeneficiary(isOpen);
}
