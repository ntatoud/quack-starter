// On every page, not the consent page alone: a framed sign-in page would lead to it with no new response,
// and the User would approve under a decoy what they cannot see.
export function pageHeaders(): Readonly<Record<"Content-Security-Policy", string>> {
  return { "Content-Security-Policy": "frame-ancestors 'none'" };
}
