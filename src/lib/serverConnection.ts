const SERVER_URL_STORAGE_KEY = 'cistek_sync_server_url';

function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `http://${trimmed}`;
}

export function getCustomServerBaseUrl(): string {
  try {
    const stored = localStorage.getItem(SERVER_URL_STORAGE_KEY);
    if (stored && stored.trim()) {
      return normalizeBaseUrl(stored);
    }
  } catch {
    // Ignore storage restriction
  }
  const envUrl =
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_API_URL || '';
  return envUrl ? normalizeBaseUrl(envUrl) : '';
}

export function setCustomServerBaseUrl(url: string | null): void {
  try {
    if (!url || !url.trim()) {
      localStorage.removeItem(SERVER_URL_STORAGE_KEY);
    } else {
      localStorage.setItem(SERVER_URL_STORAGE_KEY, normalizeBaseUrl(url));
    }
  } catch {
    // Ignore storage restriction
  }
}

export function getEffectiveServerOrigin(): string {
  const custom = getCustomServerBaseUrl();
  if (custom) return custom;
  if (typeof window !== 'undefined' && /^https?:$/i.test(window.location.protocol)) {
    return window.location.origin;
  }
  return 'http://127.0.0.1:3000';
}

export function buildApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const custom = getCustomServerBaseUrl();
  if (custom) {
    return `${custom}${cleanPath}`;
  }
  if (typeof window !== 'undefined' && /^https?:$/i.test(window.location.protocol)) {
    return cleanPath;
  }
  return `http://127.0.0.1:3000${cleanPath}`;
}

export function buildWsUrl(token: string): string {
  const origin = getEffectiveServerOrigin();
  const parsed = new URL(origin);
  const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${wsProto}//${parsed.host}/ws?token=${encodeURIComponent(token)}`;
}
