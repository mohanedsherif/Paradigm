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
    // AI detection can run on the selected media without changing category.
    // A category is only required for the separate move action.
    redetectDisabled: unavailable || !hasSelection,
    removeDisabled: unavailable || !hasSelection,
  };
}
