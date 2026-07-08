import { StatusBadge } from './StatusBadge.jsx';

export function Hero({ status, message }) {
  return (
    <section className="hero-card">
      <div>
        <p className="eyebrow">Paradigm KMS</p>
        <h1>Visual reference library</h1>
        <p className="lead">
          Manage event references, production details, media, documents, and team activity from one focused workspace.
        </p>
      </div>

      <div className="hero-card__panel">
        <StatusBadge status={status} />
        {message ? <p className="message">{message}</p> : null}
      </div>
    </section>
  );
}
