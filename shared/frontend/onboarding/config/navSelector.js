// AppShell.jsx stamps every sidebar link with data-tour="nav-<route>" (the
// item's full route path, not its internal id — different portals build
// their nav from different shapes: some department configs use short
// semantic ids, others use plain [label, route] tuples where the "id" IS
// the route. The route is the one thing every nav item always has, so it is
// the only stable, portal-agnostic key tour steps can target.
export function navSelector(route) {
  return `[data-tour="nav-${route}"]`;
}
