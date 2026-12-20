import { Capacitor, registerPlugin } from '@capacitor/core';

const SERVER_URL_STORAGE_KEY = 'cistek_sync_server_url';
const SHARED_TAILSCALE_PREFIX = 'cistek_shared_ts_url:';

export function getSharedTailscaleUrl(companyId?: string): string {
  try {
    const key = companyId ? `${SHARED_TAILSCALE_PREFIX}${companyId}` : `${SHARED_TAILSCALE_PREFIX}default`;
    return localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

export function setSharedTailscaleUrl(url: string | null, companyId?: string): void {
  try {
    const key = companyId ? `${SHARED_TAILSCALE_PREFIX}${companyId}` : `${SHARED_TAILSCALE_PREFIX}default`;
    if (!url || !url.trim()) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, normalizeBaseUrl(url));
    }
  } catch {
    // ignore storage errors
  }
}

export function isMixedContentBlocked(targetUrl: string): boolean {
  if (typeof window === 'undefined') return false;
  if (isNativeCapacitorApp() || isElectronApp()) return false;
  if (window.location.protocol !== 'https:') return false;
  try {
    const parsed = new URL(normalizeBaseUrl(targetUrl));
    if (parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    // Browsers treat localhost / 127.0.0.1 as potentially trustworthy, unlike 100.x.x.x or 192.168.x.x
    if (host === 'localhost' || host === '127.0.0.1') return false;
    return true;
  } catch {
    return false;
  }
}

export function isTailscaleIp(host: string): boolean {
  const match = host.trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return false;
  const a = Number(match[1]);
  const b = Number(match[2]);
  return a === 100 && b >= 64 && b <= 127;
}

export function isTailscaleHost(rawUrl: string): boolean {
  if (!rawUrl || !rawUrl.trim()) return false;
  try {
    const candidate = /^https?:\/\//i.test(rawUrl.trim())
      ? rawUrl.trim()
      : `http://${rawUrl.trim()}`;
    const host = new URL(candidate).hostname.toLowerCase();
    return host.endsWith('.ts.net') || isTailscaleIp(host);
  } catch {
    const stripped = rawUrl.trim().replace(/^https?:\/\//i, '').split(/[/:?#]/)[0].toLowerCase();
    return stripped.endsWith('.ts.net') || isTailscaleIp(stripped);
  }
}

export function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  // Auto-append :3000 for bare IPv4 addresses (LAN / Tailscale 100.x.x.x) or bare .ts.net hostnames
  const isBareIp = /^(\d{1,3}\.){3}\d{1,3}$/.test(trimmed);
  const isBareTsNet = /^[a-z0-9.-]+\.ts\.net$/i.test(trimmed);
  if (isBareIp || isBareTsNet) {
    return `http://${trimmed}:3000`;
  }
  return `http://${trimmed}`;
}

export function isNativeCapacitorApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function isElectronApp(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { cistekDesktop?: { isDesktop?: boolean } }).cistekDesktop?.isDesktop)
  );
}

export function isNativeCapacitorLocalOrigin(): boolean {
  if (!isNativeCapacitorApp()) return false;
  if (getCustomServerBaseUrl()) return false;
  if (typeof window === 'undefined') return true;
  const host = window.location.hostname.toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '';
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

export function isNgrokUrl(rawUrl: string): boolean {
  try {
    const base =
      typeof window !== 'undefined' && /^https?:$/i.test(window.location.protocol)
        ? window.location.origin
        : getEffectiveServerOrigin();
    const host = new URL(rawUrl, base).hostname.toLowerCase();
    return (
      host.endsWith('.ngrok-free.dev') ||
      host.endsWith('.ngrok-free.app') ||
      host.endsWith('.ngrok.dev') ||
      host.endsWith('.ngrok.app') ||
      host.endsWith('.ngrok.io')
    );
  } catch {
    return false;
  }
}

export function getTunnelHeaders(rawUrl: string): Record<string, string> {
  return isNgrokUrl(rawUrl) ? { 'ngrok-skip-browser-warning': 'true' } : {};
}

export interface ServerTestResult {
  ok: boolean;
  origin: string;
  lanUrls: string[];
  tailscaleUrls: string[];
  isTailscale?: boolean;
  mixedContentBlocked?: boolean;
  host?: string;
  error?: string;
}

export interface DiscoveredServer {
  url: string;
  host: string;
  version: string;
  isSelf?: boolean;
}

interface CistekDiscoveryPlugin {
  discoverServers(options?: { timeoutMs?: number }): Promise<{ servers?: DiscoveredServer[] }>;
}

const CistekDiscovery = registerPlugin<CistekDiscoveryPlugin>('CistekDiscovery');

export function canAutoDiscoverLan(): boolean {
  if (isNativeCapacitorApp()) return true;
  if (isElectronApp()) {
    const bridge = (
      window as unknown as {
        cistekDesktop?: { discoverServers?: (timeoutMs?: number) => Promise<DiscoveredServer[]> };
      }
    ).cistekDesktop;
    return typeof bridge?.discoverServers === 'function';
  }
  return false;
}

function sanitizeDiscoveredServers(items: unknown): DiscoveredServer[] {
  if (!Array.isArray(items)) return [];
  const seen = new Set<string>();
  const result: DiscoveredServer[] = [];
  for (const entry of items) {
    if (!entry || typeof entry !== 'object') continue;
    const raw = entry as Record<string, unknown>;
    const rawUrl = typeof raw.url === 'string' ? normalizeBaseUrl(raw.url) : '';
    if (!rawUrl) continue;
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
      if (!/^https?:$/i.test(parsed.protocol)) continue;
    } catch {
      continue;
    }
    if (seen.has(parsed.origin)) continue;
    seen.add(parsed.origin);
    const host =
      typeof raw.host === 'string' && raw.host.trim()
        ? raw.host.trim().slice(0, 64)
        : parsed.hostname;
    const version =
      typeof raw.version === 'string' && raw.version.trim()
        ? raw.version.trim().slice(0, 24)
        : '3.0.0';
    result.push({
      url: parsed.origin,
      host,
      version,
      isSelf: Boolean(raw.isSelf),
    });
  }
  return result;
}

export async function discoverLanServers(timeoutMs = 1800): Promise<DiscoveredServer[]> {
  const clampedMs = Math.max(700, Math.min(4000, Number(timeoutMs) || 1800));
  try {
    if (isNativeCapacitorApp()) {
      const res = await CistekDiscovery.discoverServers({ timeoutMs: clampedMs });
      return sanitizeDiscoveredServers(res?.servers);
    }
    if (isElectronApp()) {
      const bridge = (
        window as unknown as {
          cistekDesktop?: { discoverServers?: (ms?: number) => Promise<DiscoveredServer[]> };
        }
      ).cistekDesktop;
      if (typeof bridge?.discoverServers === 'function') {
        const res = await bridge.discoverServers(clampedMs);
        return sanitizeDiscoveredServers(res);
      }
    }
  } catch {
    // Ignore discovery failure; caller displays manual IP option
  }
  return [];
}

export async function testServerConnection(rawUrl: string, timeoutMs = 8000): Promise<ServerTestResult> {
  const normalized = normalizeBaseUrl(rawUrl);
  const origin =
    normalized ||
    (typeof window !== 'undefined' && /^https?:$/i.test(window.location.protocol)
      ? window.location.origin
      : 'http://127.0.0.1:3000');

  let parsed: URL;
  try {
    parsed = new URL(origin);
    if (!/^https?:$/i.test(parsed.protocol)) {
      throw new Error('Protocolo inválido');
    }
  } catch {
    return {
      ok: false,
      origin,
      lanUrls: [],
      tailscaleUrls: [],
      error: 'Dirección inválida. Usa un formato como http://100.x.x.x:3000 (Tailscale), http://192.168.1.50:3000 o https://tu-erp.com',
    };
  }

  if (isMixedContentBlocked(parsed.origin)) {
    const tailscale = isTailscaleHost(parsed.origin);
    return {
      ok: false,
      origin: parsed.origin,
      lanUrls: [],
      tailscaleUrls: [],
      isTailscale: tailscale,
      mixedContentBlocked: true,
      error: tailscale
        ? `Estás abriendo el ERP desde una página web segura (HTTPS) y el navegador bloquea conectar directo a ${parsed.origin} (HTTP). Úsala en la app Android (APK), en PC Windows (.exe) o abriendo ${parsed.origin} directo en Chrome. También puedes guardarla abajo para generar el QR y compartirla.`
        : `El navegador bloquea conectar desde HTTPS a ${parsed.origin} (HTTP). Abre ${parsed.origin} directamente o usa la app Android / PC (.exe).`,
    };
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${parsed.origin}/api/server-info`, {
      method: 'GET',
      headers: { Accept: 'application/json', ...getTunnelHeaders(parsed.origin) },
      signal: controller.signal,
    });
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('application/json')) {
      return {
        ok: false,
        origin: parsed.origin,
        lanUrls: [],
        tailscaleUrls: [],
        error: `No se encontró un servidor CISTek ERP en ${parsed.origin}. Verifica que CISTek ERP esté abierto en la PC servidor y escuchando en el puerto 3000.`,
      };
    }
    const data = (await res.json()) as {
      ok?: boolean;
      lanUrls?: string[];
      tailscaleUrls?: string[];
      host?: string;
    };
    if (!data || data.ok !== true) {
      return {
        ok: false,
        origin: parsed.origin,
        lanUrls: [],
        tailscaleUrls: [],
        error: `El equipo en ${parsed.origin} no respondió como servidor CISTek ERP.`,
      };
    }
    const tailscale = isTailscaleHost(parsed.origin);
    return {
      ok: true,
      origin: parsed.origin,
      lanUrls: Array.isArray(data.lanUrls) ? data.lanUrls : [],
      tailscaleUrls: Array.isArray(data.tailscaleUrls) ? data.tailscaleUrls : [],
      isTailscale: tailscale,
      host: typeof data.host === 'string' ? data.host : undefined,
    };
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    const tsHint = isTailscaleHost(parsed.origin)
      ? ' Revisa estos 3 puntos: (1) Tailscale activo en verde en ambos equipos con la misma cuenta, (2) CISTek ERP abierto en la PC servidor (puerto 3000), y (3) puerto TCP 3000 permitido en el Firewall de Windows.'
      : ' Verifica que la PC esté encendida, en la misma red Wi-Fi (o Tailscale) y con el puerto 3000 permitido en el Firewall de Windows.';
    return {
      ok: false,
      origin: parsed.origin,
      lanUrls: [],
      tailscaleUrls: [],
      isTailscale: isTailscaleHost(parsed.origin),
      error: isAbort
        ? `Tiempo agotado al conectar con ${parsed.origin}.${tsHint}`
        : `No se pudo contactar ${parsed.origin}.${tsHint}`,
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export const MISSING_ANDROID_SERVER_MSG =
  'Aún no hay una PC servidor conectada. Puedes entrar en "Usar en este Android (sin servidor PC)" o configurar tu IP de Tailscale / QR después en Configuración.';

export const TAILSCALE_ANDROID_URL = 'https://play.google.com/store/apps/details?id=com.tailscale.ipn';
export const TAILSCALE_WINDOWS_URL = 'https://tailscale.com/download/windows';

export interface ParsedPairingPayload {
  url: string;
  companyId?: string;
  companyName?: string;
}

export function buildPairingPayload(
  rawUrl: string,
  options?: { companyId?: string; companyName?: string }
): string {
  const normalized = normalizeBaseUrl(rawUrl);
  if (!normalized) return '';
  try {
    const parsed = new URL(normalized);
    parsed.searchParams.set('cistek_pair', '1');
    if (options?.companyId) parsed.searchParams.set('cid', options.companyId);
    if (options?.companyName) parsed.searchParams.set('cname', options.companyName.slice(0, 60));
    return parsed.toString();
  } catch {
    return normalized;
  }
}

export function parsePairingPayload(raw: string): ParsedPairingPayload | null {
  const text = raw.trim();
  if (!text) return null;

  // 1. JSON payload
  if (text.startsWith('{') && text.endsWith('}')) {
    try {
      const obj = JSON.parse(text) as Record<string, unknown>;
      const candidate =
        typeof obj.url === 'string'
          ? obj.url
          : typeof obj.serverUrl === 'string'
          ? obj.serverUrl
          : '';
      const normalized = normalizeBaseUrl(candidate);
      if (!normalized) return null;
      const u = new URL(normalized);
      if (!/^https?:$/i.test(u.protocol)) return null;
      return {
        url: u.origin,
        companyId: typeof obj.companyId === 'string' ? obj.companyId : undefined,
        companyName: typeof obj.companyName === 'string' ? obj.companyName : undefined,
      };
    } catch {
      // fall through
    }
  }

  // 2. Custom URI scheme (cistek://connect?url=... or cistek-erp://connect?url=...)
  if (/^cistek(-erp)?:\/\//i.test(text)) {
    try {
      const fake = text.replace(/^cistek(-erp)?:\/\//i, 'http://local/');
      const parsed = new URL(fake);
      const target = parsed.searchParams.get('url') || parsed.searchParams.get('server') || '';
      const normalized = normalizeBaseUrl(target);
      if (!normalized) return null;
      const u = new URL(normalized);
      if (!/^https?:$/i.test(u.protocol)) return null;
      return {
        url: u.origin,
        companyId: parsed.searchParams.get('cid') || undefined,
        companyName: parsed.searchParams.get('cname') || undefined,
      };
    } catch {
      return null;
    }
  }

  // 3. Standard http(s) URL (including ?cistek_pair=1&cid=...&cname=...) or bare IP / .ts.net
  const normalized = normalizeBaseUrl(text);
  if (!normalized) return null;
  try {
    const parsed = new URL(normalized);
    if (!/^https?:$/i.test(parsed.protocol)) return null;
    return {
      url: parsed.origin,
      companyId: parsed.searchParams.get('cid') || undefined,
      companyName: parsed.searchParams.get('cname') || undefined,
    };
  } catch {
    return null;
  }
}

export function buildTailscaleShareMessage(serverUrl: string, companyName?: string): string {
  const origin = normalizeBaseUrl(serverUrl) || getEffectiveServerOrigin();
  const isTs = isTailscaleHost(origin);
  const title = companyName ? `CISTek ERP — ${companyName}` : 'CISTek ERP Corporativo';
  const lines = [
    `*${title}*`,
    isTs
      ? `IP fija del servidor (Tailscale): ${origin}`
      : `Dirección del servidor: ${origin}`,
    '',
    'Para conectar tu celular, tablet o PC:',
    ...(isTs
      ? [
          `1. Instala Tailscale (misma cuenta en todos los equipos):`,
          `   • Android: ${TAILSCALE_ANDROID_URL}`,
          `   • Windows: ${TAILSCALE_WINDOWS_URL}`,
          `2. Actívalo en verde (Connected).`,
          `3. Abre CISTek ERP → "Conexión Servidor en Tiempo Real" → escanea el QR de la PC o pega esta IP: ${origin}`,
        ]
      : [
          `1. Conéctate al mismo Wi-Fi o activa Tailscale.`,
          `2. Abre CISTek ERP → "Conexión Servidor en Tiempo Real" → escanea el QR de la PC o pega: ${origin}`,
        ]),
  ];
  return lines.join('\n');
}

export function consumePairingQueryFromUrl(): void {
  if (typeof window === 'undefined') return;
  try {
    const params = new URLSearchParams(window.location.search);
    const hasPair = params.get('cistek_pair') === '1';
    const explicitServer = params.get('cistek_server');
    if (!hasPair && !explicitServer) return;

    if (explicitServer) {
      const parsed = parsePairingPayload(explicitServer);
      if (parsed?.url) {
        setCustomServerBaseUrl(parsed.url);
      }
    } else if (hasPair && /^https?:$/i.test(window.location.protocol)) {
      const host = window.location.hostname.toLowerCase();
      if (host !== 'localhost' && host !== '127.0.0.1') {
        setCustomServerBaseUrl(window.location.origin);
      }
    }

    const cid = params.get('cid');
    const cname = params.get('cname');
    if (cid && cname) {
      try {
        localStorage.setItem(
          'cistek_remembered_company',
          JSON.stringify({ id: cid, nombre: cname })
        );
      } catch {
        // ignore storage error
      }
    }

    params.delete('cistek_pair');
    params.delete('cistek_server');
    params.delete('cid');
    params.delete('cname');
    const qs = params.toString();
    const cleanUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', cleanUrl);
  } catch {
    // ignore URL errors
  }
}
