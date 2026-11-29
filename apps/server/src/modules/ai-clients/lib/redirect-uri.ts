// RFC 8252 s7.3: an app on this machine picks its port when it starts.
const loopbackHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function isLoopback(url: Readonly<URL>): boolean {
  return loopbackHosts.has(url.hostname);
}

/** The same redirect URI: exactly, or on this machine on any port (RFC 8252 s7.3). */
export function redirectUriMatches(listed: string, requested: string): boolean {
  if (listed === requested) return true;
  const listedUri = URL.parse(listed);
  const requestedUri = URL.parse(requested);

  if (
    listedUri === null ||
    requestedUri === null ||
    !isLoopback(listedUri) ||
    !isLoopback(requestedUri)
  )
    return false;
  listedUri.port = "";
  requestedUri.port = "";

  return listedUri.href === requestedUri.href;
}
