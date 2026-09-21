const reviewableStatuses = new Set([
  'submitted',
  'resubmitted',
  'processing',
  'partially_ready',
  'ready',
  'under_review',
  'am_editing',
]);

const editableStatuses = new Set(['under_review', 'am_editing']);

export function getPhotographyGalleryAccess(value) {
  const status = String(value || '').trim().toLowerCase();
  const canReview = reviewableStatuses.has(status);
  const editable = editableStatuses.has(status);

  return {
    status,
    canReview,
    editable,
    canStartReview: canReview && !editable,
  };
}

export function getPhotographyGalleryActionState({ editable, pending, selectedCount, targetCategory }) {
  const unavailable = !editable || Boolean(pending);
  const hasSelection = Number(selectedCount) > 0;

  return {
    moveDisabled: unavailable || !hasSelection || !targetCategory,
    removeDisabled: unavailable || !hasSelection,
  };
}
