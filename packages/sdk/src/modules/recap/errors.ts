import type { RecapUnavailableReason } from "./types";

/** A recap request without a recap: a failure the page should offer a retry for, unless the answer gave a `reason`. */
export class RecapApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly reason?: RecapUnavailableReason
  ) {
    super(message);
    this.name = "RecapApiError";
  }
}
