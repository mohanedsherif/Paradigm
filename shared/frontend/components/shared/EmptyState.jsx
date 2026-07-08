export function EmptyState({ title = 'Nothing here yet', message = 'New activity will appear here when it is available.' }) {
  return (
    <div className="empty-state">
      <strong>{title}</strong>
      <p>{message}</p>
    </div>
  );
}
