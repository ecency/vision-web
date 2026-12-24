/** The link that hands a login to the Ecency app, which asks before it signs in. */
export function buildAuthTransferUri(
  username: string,
  accessToken: string,
  refreshToken: string,
  expiresIn: number
): string {
  const params = new URLSearchParams({
    username,
    accessToken,
    refreshToken,
    expiresIn: String(expiresIn)
  });
  return `ecency://auth-transfer?${params.toString()}`;
}

/** Whether this device can have the Ecency app. Not for the server or a first render. */
export function canOpenApp(): boolean {
  const { userAgent, maxTouchPoints } = navigator;
  // An iPad names itself a Mac; no Mac has a touch screen.
  return /Android|iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && maxTouchPoints > 1);
}

export function openInApp(uri: string) {
  window.location.href = uri;
}
