export function StatusBadge({ status }) {
  const isOnline = status === 'online';
  const isChecking = status === 'checking';

  return (
    <div className="status-card">
      <span className={`dot ${isChecking ? 'checking' : isOnline ? 'online' : 'offline'}`} />
      <div>
        <strong>API connection</strong>
        <p>{status}</p>
      </div>
    </div>
  );
}
