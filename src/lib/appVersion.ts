export const APP_VERSION = '3.0.0';

const APPLIED_VERSION_KEY = 'cistek_applied_app_version';
const RELOAD_ATTEMPT_KEY = 'cistek_update_reload_attempt';

/**
 * Ensures we never enter an infinite reload/update loop when a new version
 * is deployed or when Electron/PWA restarts after applying an update.
 */
export function markCurrentVersionApplied(): void {
  try {
    localStorage.setItem(APPLIED_VERSION_KEY, APP_VERSION);
    sessionStorage.removeItem(RELOAD_ATTEMPT_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function shouldTriggerVersionReload(serverVersion?: string): boolean {
  if (!serverVersion || serverVersion === APP_VERSION) {
    markCurrentVersionApplied();
    return false;
  }
  try {
    const alreadyApplied = localStorage.getItem(APPLIED_VERSION_KEY);
    if (alreadyApplied === serverVersion) return false;
    const lastAttempt = sessionStorage.getItem(RELOAD_ATTEMPT_KEY);
    if (lastAttempt === serverVersion) return false;
    sessionStorage.setItem(RELOAD_ATTEMPT_KEY, serverVersion);
    localStorage.setItem(APPLIED_VERSION_KEY, serverVersion);
    return true;
  } catch {
    return false;
  }
}
