const EXCLUDED_PATHS = ["/login", "/logout", "/password-reset", "/signup"];
const SAFE_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:"]);

export function withoutHash(url: URL) {
  return `${url.origin}${url.pathname}${url.search}`;
}

export function isSameDocumentUrl(left: URL, right: URL) {
  return withoutHash(left) === withoutHash(right);
}

export function isPartialNavigationCandidate(url: URL, currentUrl: URL) {
  return (
    (url.protocol === "http:" || url.protocol === "https:") &&
    url.origin === currentUrl.origin &&
    url.protocol === currentUrl.protocol &&
    !EXCLUDED_PATHS.some((prefix) => url.pathname === prefix || url.pathname.startsWith(`${prefix}/`))
  );
}

export function resolveNavigationUrl(value: string, baseUrl: string | URL) {
  try {
    const target = new URL(value, baseUrl);
    return SAFE_PROTOCOLS.has(target.protocol) ? target : null;
  } catch {
    return null;
  }
}
