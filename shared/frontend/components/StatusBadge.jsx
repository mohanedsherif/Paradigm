export function StatusBadge({ status, label = 'API connection' }) {
  const isOnline = status === 'online';
  const isChecking = status === 'checking';

  return (
    <div className="status-card">
      <span className={`dot ${isChecking ? 'checking' : isOnline ? 'online' : 'offline'}`} />
      <div>
        <strong>{label}</strong>
        <p>{status}</p>
      </div>
    </div>
  );
}
