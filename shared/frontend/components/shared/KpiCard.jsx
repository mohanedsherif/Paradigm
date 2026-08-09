import { useNavigate } from 'react-router';

export function KpiCard({ label, value, delta, deltaTone, tone = 'default', to, onClick, icon }) {
  const navigate = useNavigate();
  const interactive = Boolean(to || onClick);

  function handleClick() {
    if (onClick) onClick();
    else if (to) navigate(to);
  }

  const Tag = interactive ? 'button' : 'div';

  return (
    <Tag
      type={interactive ? 'button' : undefined}
      className={`sd-kpi-card sd-kpi-card--${tone}${interactive ? ' sd-kpi-card--interactive' : ''}`}
      onClick={interactive ? handleClick : undefined}
    >
      <div className="sd-kpi-card__top">
        <span className="sd-kpi-card__label">{label}</span>
        {icon ? <span className="sd-kpi-card__icon" aria-hidden="true">{icon}</span> : null}
      </div>
      <strong className="sd-kpi-card__value">{value}</strong>
      {delta ? <span className={`sd-kpi-card__delta sd-kpi-card__delta--${deltaTone || 'neutral'}`}>{delta}</span> : null}
    </Tag>
  );
}
