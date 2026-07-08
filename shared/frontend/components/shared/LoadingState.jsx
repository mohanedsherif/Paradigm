export function LoadingState({ label = 'Loading' }) {
  return (
    <main className="portal-center">
      <div className="loading-state">
        <span className="loading-dot" />
        <strong>{label}</strong>
      </div>
    </main>
  );
}
