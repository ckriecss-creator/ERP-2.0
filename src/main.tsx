import { createRoot } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { GoogleBridgeRelay } from './components/GoogleBridgeRelay.tsx';
import { extractGoogleBridgeParams } from './lib/googleAuth.ts';
import { consumePairingQueryFromUrl } from './lib/serverConnection.ts';
import { applyCachedThemeEarly } from './lib/themes.ts';
import { markCurrentVersionApplied, shouldTriggerVersionReload } from './lib/appVersion.ts';
import { getEffectiveServerOrigin } from './lib/serverConnection.ts';
import './index.css';

// Evitar bucles de recarga al reiniciar tras una actualización.
markCurrentVersionApplied();

const googleBridge = extractGoogleBridgeParams();
if (!googleBridge.active) {
  consumePairingQueryFromUrl();
}
applyCachedThemeEarly();

const isNativeApp =
  (() => {
    try {
      return Capacitor.isNativePlatform();
    } catch {
      return false;
    }
  })() ||
  Boolean(
    typeof window !== 'undefined' &&
      (window as unknown as { cistekDesktop?: { isDesktop?: boolean } }).cistekDesktop?.isDesktop
  );

if (!googleBridge.active) {
  if (isNativeApp) {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => {});
    }
  } else {
    registerSW({ immediate: true });
  }
}

if (!googleBridge.active) {
  fetch(`${getEffectiveServerOrigin()}/api/server-info`, { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((info: { version?: string } | null) => {
      if (info?.version && shouldTriggerVersionReload(info.version)) {
        window.location.reload();
      }
    })
    .catch(() => {});
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    {googleBridge.active ? <GoogleBridgeRelay /> : <App />}
  </ErrorBoundary>
);
