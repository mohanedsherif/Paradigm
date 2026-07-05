import { StatusBadge } from './StatusBadge.jsx';

export function Hero({ status, message }) {
  return (
    <section className="hero">
      <p className="eyebrow">React + Node.js</p>
      <h1>Paradigm starter</h1>
      <p className="lead">
        This project is arranged as a maintainable software-development foundation with a React frontend and a Node.js backend.
      </p>

      <StatusBadge status={status} />

      {message ? <p className="message">{message}</p> : null}
    </section>
  );
}
