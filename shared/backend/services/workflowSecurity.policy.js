const accountManagerReviewablePackageStatuses = new Set([
  'published_to_account_manager',
  'viewed_by_account_manager',
  'republished'
]);

function normalizeId(value) {
  return value === undefined || value === null ? '' : String(value);
}

function cloneJson(value, fallback = {}) {
  if (!value || typeof value !== 'object') return fallback;
  return JSON.parse(JSON.stringify(value));
}

function normalizeSha256(value) {
  const normalized = String(value || '').trim().toLowerCase();
  return /^[a-f0-9]{64}$/.test(normalized) ? normalized : '';
}

export function hasAccountManagerPackageSupervisorAccess(actor) {
  return ['super_admin', 'account_manager_admin'].includes(actor?.role);
}

export function canAccessAccountManagerPackage(actor, prPackage) {
  if (!actor || !prPackage) return false;
  if (hasAccountManagerPackageSupervisorAccess(actor)) return true;
  const recipientId = prPackage.accountManagerId ?? prPackage.account_manager_id ?? prPackage.recipientUserId;
  if (normalizeId(recipientId) !== '' && normalizeId(recipientId) === normalizeId(actor.id)) return true;
  const delegatedIds = Array.isArray(prPackage.delegatedAccountManagerIds) ? prPackage.delegatedAccountManagerIds : [];
  return delegatedIds.some((id) => normalizeId(id) === normalizeId(actor.id));
}

export function canPerformAccountManagerPackageReview(status) {
  return accountManagerReviewablePackageStatuses.has(String(status || ''));
}

export function buildEditablePackageRevision(currentVersion, {
  versionNumber,
  actorId,
  createdById = actorId,
  timestamp
}) {
  return {
    packageId: currentVersion.packageId,
    versionNumber,
    status: 'in_preparation',
    description: currentVersion.description || '',
    studioMessage: '',
    exportConfiguration: cloneJson(currentVersion.exportConfiguration, {}),
    immutable: false,
    revisionOfVersionId: currentVersion.id,
    changeRequestedBy: actorId,
    createdBy: createdById,
    createdAt: timestamp,
    submittedAt: null,
    approvedAt: null,
    publishedAt: null
  };
}

export function buildEditablePackageRevisionItem(item, packageVersionId) {
  return {
    packageVersionId,
    mediaVersionId: item.mediaVersionId,
    position: item.position,
    selectionType: item.selectionType || 'secondary',
    caption: item.caption || '',
    altText: item.altText || '',
    deliveryNote: item.deliveryNote || '',
    approvalStatus: 'pending',
    sourcePackageItemId: item.id
  };
}

export function packageMediaEligibility(prPackage, mediaVersion, media) {
  if (!mediaVersion || !media) return { eligible: false, reason: 'missing_media' };
  if (normalizeId(mediaVersion.mediaAssetId) !== normalizeId(media.id)) {
    return { eligible: false, reason: 'version_asset_mismatch' };
  }
  if (normalizeId(media.eventId) !== normalizeId(prPackage.eventId)) {
    return { eligible: false, reason: 'event_mismatch' };
  }
  if (media.deletedAt || media.archivedAt) {
    return { eligible: false, reason: 'media_unavailable' };
  }
  if (String(mediaVersion.approvalStatus || '').toLowerCase() !== 'approved') {
    return { eligible: false, reason: 'version_not_approved' };
  }
  if (
    mediaVersion.storageVerificationStatus !== 'verified'
    || !mediaVersion.oneDriveDriveId
    || !mediaVersion.oneDriveItemId
    || !mediaVersion.oneDriveParentItemId
  ) {
    return { eligible: false, reason: 'storage_not_verified' };
  }
  return { eligible: true, reason: '' };
}

export function verifyDriveItemBinding(item, expected) {
  const failures = [];
  const expectedSize = Number(expected.size);
  const actualSize = Number(item?.size);
  const expectedSha256 = normalizeSha256(expected.sha256);
  const remoteSha256 = normalizeSha256(item?.file?.hashes?.sha256Hash);

  if (!item?.id || normalizeId(item.id) !== normalizeId(expected.itemId)) failures.push('item_id');
  if (!item?.file) failures.push('item_type');
  if (!item?.parentReference?.id || normalizeId(item.parentReference.id) !== normalizeId(expected.parentItemId)) failures.push('parent_item_id');
  if (item?.parentReference?.driveId && expected.driveId
    && normalizeId(item.parentReference.driveId) !== normalizeId(expected.driveId)) failures.push('drive_id');
  if (!item?.name || String(item.name) !== String(expected.name || '')) failures.push('name');
  if (!Number.isFinite(actualSize) || actualSize !== expectedSize) failures.push('size');
  if (expectedSha256 && remoteSha256 && expectedSha256 !== remoteSha256) failures.push('sha256');

  return {
    valid: failures.length === 0,
    failures,
    remoteSha256,
    checksumVerified: Boolean(expectedSha256 && remoteSha256 && expectedSha256 === remoteSha256)
  };
}

export function accountManagerNotificationDestination(resourceType, resourceId) {
  const id = encodeURIComponent(String(resourceId ?? ''));
  const type = String(resourceType || '').toLowerCase();
  if (['event', 'events'].includes(type)) return `/account-manager/events/${id}`;
  if (['package', 'pr_package', 'published_package'].includes(type)) return `/account-manager/packages/${id}`;
  if (['request', 'studio_request'].includes(type)) return `/account-manager/studio-requests/${id}?tab=conversation`;
  if (['feedback', 'package_feedback'].includes(type)) return `/account-manager/feedback/${id}`;
  if (['photo_update', 'photo_update_request'].includes(type)) return `/account-manager/photo-updates/${id}`;
  if (['photographer_task', 'photographer-task'].includes(type)) return `/account-manager/photographer-tasks/${id}?tab=uploads`;
  if (['proposal', 'study'].includes(type)) return `/account-manager/proposals/${id}`;
  if (type === 'task') return `/account-manager/tasks/${id}`;
  return null;
}
