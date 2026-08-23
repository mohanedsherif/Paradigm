export function ParadigmLogoLockup({ compact = false, className = '' }) {
  return (
    <div className={`logo-lockup ${compact ? 'logo-lockup--compact' : ''} ${className}`.trim()}>
      <img
        className="logo-lockup__image"
        src="/paradigm-logo-2.png"
        alt="Paradigm Capital Group"
      />
    </div>
  );
}
