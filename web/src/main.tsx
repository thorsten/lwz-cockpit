import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './style.css';

// Die allererste Fassung hat auf localhost einen Service Worker registriert – wieder entfernen
void navigator.serviceWorker
  ?.getRegistrations()
  .then((all) => Promise.all(all.map((r) => r.unregister())))
  .catch(() => undefined);

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
