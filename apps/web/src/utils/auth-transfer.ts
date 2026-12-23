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
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

export function openInApp(uri: string) {
  window.location.href = uri;
}
