function normalizeSegment(value) {
  return String(value || '')
    .trim()
    .replace(/^\/+|\/+$/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function portalRouteKey(config, pathOrSlug) {
  const prefix = String(config?.prefix || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const normalized = String(pathOrSlug || '')
    .replace(new RegExp(`^/?${prefix}/?`), '')
    .replace(/^\/+|\/+$/g, '');
  return normalizeSegment(normalized || 'dashboard');
}

export function translatePortalTitle(t, config) {
  return t(`portals.${config.key}.title`, { defaultValue: config.title });
}

export function translatePortalBreadcrumb(t, config) {
  return t(`portals.${config.key}.breadcrumb`, {
    defaultValue: translatePortalTitle(t, config)
  });
}

export function translatePortalNavigation(t, config, label, path) {
  const routeKey = portalRouteKey(config, path);
  return t(`portals.${config.key}.nav.${routeKey}`, { defaultValue: label });
}

export function translatePortalPage(t, config, slug) {
  const routeKey = portalRouteKey(config, slug);
  const fallback = config.pages?.[slug] || config.pages?.dashboard || config.title;
  return t(`portals.${config.key}.pages.${routeKey}`, { defaultValue: fallback });
}

export function translatePortalSection(t, config, section) {
  const sectionKey = normalizeSegment(section || 'Navigation');
  return t(`portals.${config.key}.sections.${sectionKey}`, {
    defaultValue: t(`navigation.sections.${sectionKey}`, { defaultValue: section })
  });
}
