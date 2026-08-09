export function ProgressBar({ value, tone = 'default', label }) {
  const percent = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  return (
    <div className="sd-progress" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <div className={`sd-progress__track sd-progress__track--${tone}`}>
        <div className="sd-progress__fill" style={{ width: `${percent}%` }} />
      </div>
      <span className="sd-progress__value">{percent}%</span>
    </div>
  );
}
