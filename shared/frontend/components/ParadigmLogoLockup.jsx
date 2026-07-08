export function ParadigmLogoLockup({ compact = false, className = '' }) {
  return (
    <div className={`logo-lockup ${compact ? 'logo-lockup--compact' : ''} ${className}`.trim()}>
      <span className="logo-lockup__mark" aria-hidden="true">
        <img src="/paradigm-logo-3.png" alt="" />
      </span>

      <span className="logo-lockup__wordmark">
        <strong>PARADIGM</strong>
        <span>CAPITAL GROUP</span>
      </span>
    </div>
  );
}
