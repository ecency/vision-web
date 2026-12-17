/** A recap request that failed for a reason the page should offer a retry for. */
export class RecapApiError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
    this.name = "RecapApiError";
  }
}
