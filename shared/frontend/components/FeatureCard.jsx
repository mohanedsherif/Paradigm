export function FeatureCard({ title, description, icon, metric, label }) {
  return (
    <article className="feature-card">
      <div className="feature-card__top">
        <span className="feature-card__icon">{icon}</span>
        <span className="feature-card__metric">
          <strong>{metric}</strong>
          {label}
        </span>
      </div>
      <h2>{title}</h2>
      <p>{description}</p>
    </article>
  );
}
