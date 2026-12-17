/** Where a recap lives and where its share card is drawn. Plain module: the page metadata reads it on the server. */
export function recapUrl(base: string, account: string, year: number): string {
  return `${base}/@${account}/recap/${year}`;
}

/** Card images are drawn from the public recap only, so they never show rewards. */
export function recapCardUrl(account: string, year: number, format: "feed" | "story"): string {
  // the extension makes the composer (and other Hive apps) take it as the post thumbnail
  return `/recap-card/${account}/${year}/${format}.png`;
}
