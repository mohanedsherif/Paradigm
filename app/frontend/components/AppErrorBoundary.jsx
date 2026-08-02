import React from 'react';
import i18n from '../i18n/index.js';

function reportClientError(error, details) {
  const payload = {
    error,
    componentStack: details?.componentStack || '',
    location: typeof window === 'undefined' ? '' : window.location.href
  };
  try {
    window.dispatchEvent(new CustomEvent('paradigm:client-error', { detail: payload }));
    if (typeof window.paradigmReportError === 'function') window.paradigmReportError(payload);
  } catch (reportingError) {
    console.error('Client error reporting hook failed.', reportingError);
  }
}

export class AppErrorBoundary extends React.Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, details) {
    reportClientError(error, details);
  }

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <main className="portal-center app-error-boundary" role="alert">
        <section className="unauthorized-card">
          <h1>{i18n.t('errors.boundaryTitle')}</h1>
          <p>{i18n.t('errors.boundaryMessage')}</p>
          <div className="studio-actions">
            <button className="primary-button" type="button" onClick={() => window.location.reload()}>
              {i18n.t('errors.reload')}
            </button>
            <button className="secondary-button" type="button" onClick={() => window.location.assign('/')}>
              {i18n.t('errors.goHome')}
            </button>
          </div>
        </section>
      </main>
    );
  }
}
