import logoUrl from '../../../../logo.png';

export function LoadingState({ label = 'Loading' }) {
  return (
    <main className="portal-center portal-loading-screen" aria-busy="true">
      <div className="loading-state" role="status" aria-live="polite">
        <img className="loading-logo" src={logoUrl} alt="Paradigm" />
        <span className="loading-label">{label}</span>
      </div>
    </main>
  );
}
