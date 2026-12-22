/**
 * An address as a CSS `url()`, or undefined without one. Quoted, with the
 * characters that would end the string percent-encoded, so an address taken
 * from a post cannot add a layer of its own.
 */
export function cssUrl(address: string | null | undefined): string | undefined {
  if (!address || typeof address !== "string") return undefined;
  return `url("${address.replace(/["\\\n\r\f]/g, encodeURIComponent)}")`;
}
