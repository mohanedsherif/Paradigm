export function StatusBadge({ status }) {
  const isOnline = status === 'online';

  return (
    <div className="status-card">
      <span className={`dot ${isOnline ? 'online' : 'offline'}`} />
      <div>
        <strong>Backend status</strong>
        <p>{status}</p>
      </div>
    </div>
  );
}
