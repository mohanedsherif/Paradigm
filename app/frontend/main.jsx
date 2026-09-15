import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './styles.css';
import '@shared/onboarding/styles/onboarding.css';
import './i18n/index.js';
import { bootstrapPreferences } from './providers/PreferencesProvider.jsx';
import { AppErrorBoundary } from './components/AppErrorBoundary.jsx';

bootstrapPreferences();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>
);
