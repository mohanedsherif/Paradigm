// Frontend and API can live on different subdomains in production (the auth
// cookie is SameSite=None there for exactly that reason), so connect-src must
// include both configured origins rather than just 'self'. style-src needs
// 'unsafe-inline' because the React UI sets `style={{...}}` widely across the
// codebase; that's a reviewed trade-off, not an oversight.
export function buildContentSecurityPolicy(envLike, { devOrigins = [] } = {}) {
  const connectSources = new Set(["'self'"]);
  for (const url of [envLike?.frontendUrl, envLike?.publicApiUrl]) {
    if (!url) continue;
    try {
      connectSources.add(new URL(url).origin);
    } catch {
      // Malformed/optional config value: skip rather than fail boot over a CSP header.
    }
  }
  if (!envLike?.realDeployment) {
    for (const origin of devOrigins) connectSources.add(origin);
  }
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob:",
    `connect-src ${[...connectSources].join(' ')}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'"
  ].join('; ');
}
