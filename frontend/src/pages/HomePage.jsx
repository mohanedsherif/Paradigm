import { FeatureCard } from '../components/FeatureCard.jsx';
import { Hero } from '../components/Hero.jsx';
import { features } from '../data/features.js';
import { useBackendStatus } from '../hooks/useBackendStatus.js';

export function HomePage() {
  const { status, message } = useBackendStatus();

  return (
    <main className="page">
      <Hero status={status} message={message} />

      <section className="grid">
        {features.map((feature) => (
          <FeatureCard
            key={feature.title}
            title={feature.title}
            description={feature.description}
          />
        ))}
      </section>
    </main>
  );
}
