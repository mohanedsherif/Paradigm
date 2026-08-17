import { insertRows, listRows, updateRows } from './dataStore.service.js';
import {
  approveAccountManagerStudioPackage,
  getAccountManagerStudioPackage,
  listAccountManagerStudioPackages,
  recordAccountManagerPackageView,
  requestAccountManagerStudioChanges
} from './studioPortal.service.js';
import { accountManagerError, assertAuthorizedPackageItem } from './accountManagerPolicy.service.js';
import { recordAccountManagerAction } from './accountManagerActivity.service.js';
import { createAccountManagerFeedback } from './accountManagerRequests.service.js';

export function listAccountManagerPackages(actor) {
  return listAccountManagerStudioPackages(actor).map((item) => withItemReviewState(item, actor));
}

export function getAccountManagerPackage(actor, packageId) {
  return withItemReviewState(getAccountManagerStudioPackage(packageId, actor), actor);
}

export function viewAccountManagerPackage(actor, packageId) {
  return withItemReviewState(recordAccountManagerPackageView(packageId, actor), actor);
}

export async function approveAccountManagerPackage(actor, packageId) {
  return approveAccountManagerStudioPackage(packageId, actor);
}

export function requestAccountManagerPackageChanges(actor, packageId, payload) {
  return requestAccountManagerStudioChanges(packageId, payload, actor);
}

export function approveAccountManagerPackageItem(actor, packageId, itemId) {
  const access = assertAuthorizedPackageItem(actor, itemId, { requireCurrent: true, requireNotExpired: true });
  if (String(access.package.id) !== String(packageId)) throw accountManagerError('PACKAGE_ITEM_NOT_FOUND', 'Package item not found.', 404);
  if (access.package.individualReviewEnabled !== true) throw accountManagerError('INDIVIDUAL_REVIEW_DISABLED', 'Individual media approval is not enabled for this package.', 409);
  if (!['published_to_account_manager', 'viewed_by_account_manager', 'republished'].includes(access.package.status)) throw accountManagerError('PACKAGE_NOT_REVIEWABLE', 'Package is not awaiting review.', 409);
  const timestamp = new Date().toISOString();
  const decision = insertRows('package_feedback', {
    publishedPackageId: access.package.id,
    packageItemId: access.item.id,
    mediaVersionId: access.item.mediaVersionId,
    authorId: actor.id,
    feedbackType: 'approved',
    comment: '',
    priority: 'normal',
    status: 'resolved',
    decision: 'approved',
    createdAt: timestamp,
    updatedAt: timestamp,
    resolvedAt: timestamp
  }).data[0];
  recordAccountManagerAction({ actor, action: 'account_manager.package_item.approve', resourceType: 'package_feedback', resourceId: decision.id, next: { packageItemId: access.item.id, decision: 'approved' }, detail: 'Recorded Account Manager approval for an immutable package item.' });
  return { id: access.item.id, packageId: access.package.id, mediaVersionId: access.item.mediaVersionId, accountManagerReviewState: 'approved', decisionId: decision.id, approvedAt: timestamp };
}

export function rejectAccountManagerPackageItem(actor, packageId, itemId, payload = {}) {
  const access = assertAuthorizedPackageItem(actor, itemId, { requireCurrent: true, requireNotExpired: true });
  if (String(access.package.id) !== String(packageId)) throw accountManagerError('PACKAGE_ITEM_NOT_FOUND', 'Package item not found.', 404);
  if (access.package.individualReviewEnabled !== true) throw accountManagerError('INDIVIDUAL_REVIEW_DISABLED', 'Individual media review is not enabled for this package.', 409);
  if (!['published_to_account_manager', 'viewed_by_account_manager', 'republished'].includes(access.package.status)) throw accountManagerError('PACKAGE_NOT_REVIEWABLE', 'Package is not awaiting review.', 409);
  const feedback = createAccountManagerFeedback(actor, {
    publishedPackageId: access.package.id,
    packageItemId: access.item.id,
    mediaVersionId: access.item.mediaVersionId,
    feedbackType: payload.feedbackType || 'change_requested',
    comment: payload.comment || payload.reason,
    priority: payload.priority || 'high'
  });
  const rejectedAt = new Date().toISOString();
  updateRows('package_feedback', [{ column: 'id', value: feedback.id }], {
    decision: 'rejected',
    updatedAt: rejectedAt
  });
  recordAccountManagerAction({
    actor,
    action: 'account_manager.package_item.reject',
    resourceType: 'package_feedback',
    resourceId: feedback.id,
    next: { packageItemId: access.item.id, decision: 'rejected' },
    detail: 'Rejected an immutable package item and sent contextual feedback to Studio.'
  });
  return {
    id: access.item.id,
    packageId: access.package.id,
    mediaVersionId: access.item.mediaVersionId,
    accountManagerReviewState: 'rejected',
    decisionId: feedback.id,
    rejectedAt
  };
}

export function createAccountManagerPackageItemFeedback(actor, packageId, itemId, payload = {}) {
  const access = assertAuthorizedPackageItem(actor, itemId, { requireCurrent: true, requireNotExpired: true });
  if (String(access.package.id) !== String(packageId)) throw accountManagerError('PACKAGE_ITEM_NOT_FOUND', 'Package item not found.', 404);
  return createAccountManagerFeedback(actor, { ...payload, publishedPackageId: packageId, packageItemId: itemId, mediaVersionId: access.item.mediaVersionId });
}

function withItemReviewState(prPackage, actor) {
  if (!prPackage?.items) return prPackage;
  const decisions = listRows('package_feedback').data
    .filter((entry) => String(entry.publishedPackageId) === String(prPackage.id) && String(entry.authorId) === String(actor.id))
    .sort((a, b) => String(a.createdAt || a.created_at).localeCompare(String(b.createdAt || b.created_at)));
  const latestByItem = new Map(decisions.filter((entry) => entry.packageItemId).map((entry) => [String(entry.packageItemId), entry]));
  return {
    ...prPackage,
    items: prPackage.items.map((item) => {
      const decision = latestByItem.get(String(item.id));
      const state = decision?.decision || (decision?.feedbackType === 'approved' ? 'approved' : decision ? 'changes_requested' : 'pending');
      return { ...item, accountManagerReviewState: state, reviewDecisionId: decision?.id || null };
    })
  };
}
