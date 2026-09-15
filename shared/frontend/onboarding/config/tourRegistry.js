import { accountManagerTour } from '../tours/accountManagerTour.js';
import { accountManagerAdminTour } from '../tours/accountManagerAdminTour.js';
import { studioTour } from '../tours/studioTour.js';
import { studioAdminTour } from '../tours/studioAdminTour.js';
import { managerTour } from '../tours/managerTour.js';
import { superAdminTour } from '../tours/superAdminTour.js';
import { studioRequestGuide } from '../workflows/studioRequestGuide.js';
import { createEventGuide } from '../workflows/createEventGuide.js';

// A single source of truth for every guide Paradigm knows how to run. Add a
// new role tour or workflow guide here and it is automatically picked up by
// role-based product tours, the Help Center, "Learn This Page", and the
// Getting Started checklist.
const guides = [
  accountManagerTour,
  accountManagerAdminTour,
  studioTour,
  studioAdminTour,
  managerTour,
  superAdminTour,
  studioRequestGuide,
  createEventGuide
];

export const tourRegistry = Object.fromEntries(guides.map((guide) => [guide.key, guide]));

export function getGuide(guideKey) {
  return tourRegistry[guideKey] || null;
}

export function isGuideAllowedForUser(guide, user) {
  if (!guide || !user) return false;
  return guide.roles.includes(user.role) || Boolean(user.permissions?.includes('*'));
}

export function listGuidesForRole(role) {
  return guides.filter((guide) => guide.roles.includes(role));
}

// The single role-specific product tour offered as "Start Tour" from the
// first-login welcome modal and as "Restart Product Tour" from Help.
export function getProductTourForRole(role) {
  return guides.find((guide) => guide.category === 'product_tour' && guide.roles.includes(role)) || null;
}

export function listWorkflowGuidesForRole(role) {
  return guides.filter((guide) => guide.category === 'workflow' && guide.roles.includes(role));
}

// "Learn This Page": every guide whose route is a prefix of the current
// pathname, most specific first.
export function findGuidesForRoute(pathname, role) {
  return guides
    .filter((guide) => guide.roles.includes(role) && guide.route && (pathname === guide.route || pathname.startsWith(`${guide.route}/`) || pathname.startsWith(`${guide.route}?`)))
    .sort((left, right) => right.route.length - left.route.length);
}
