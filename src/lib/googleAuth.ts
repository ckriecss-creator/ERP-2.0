import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import { auth } from './firebase';
import { isElectronApp, isNativeCapacitorApp } from './serverConnection';

export const SCOPES = [
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
];

/** Authorized HTTPS origin hosted in Firebase Auth for external-browser Google Sign-In relay */
export const AUTHORIZED_GOOGLE_RELAY_ORIGIN =
  'https://ais-pre-vhjhvkydbuvho2vgnqgqo7-597411182357.us-west1.run.app';

const provider = new GoogleAuthProvider();
SCOPES.forEach((scope) => provider.addScope(scope));
provider.setCustomParameters({ prompt: 'select_account' });

let isSigningIn = false;
let cachedAccessToken: string | null = null;

export function needsExternalGoogleBrowser(): boolean {
  if (typeof window === 'undefined') return false;
  if (isNativeCapacitorApp() || isElectronApp()) return true;
  const host = window.location.hostname.toLowerCase();
  const proto = window.location.protocol;
  if (proto === 'http:' || proto === 'file:' || proto === 'capacitor:') return true;
  if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0') return true;
  if (/^100\.(6[4-9]|[7-9]\d|1[0-1]\d|12[0-7])\./.test(host)) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return true;
  return false;
}

export function canUseLocalhostGoogleCallback(): boolean {
  if (typeof window === 'undefined') return false;
  if (isNativeCapacitorApp()) return false;
  const host = window.location.hostname.toLowerCase();
  return window.location.protocol === 'http:' && (host === 'localhost' || host === '127.0.0.1');
}

export function generateBridgeCode(): string {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function buildExternalGoogleRelayUrl(code: string): string {
  const params = new URLSearchParams({
    google_bridge: '1',
    code,
  });
  if (canUseLocalhostGoogleCallback() && typeof window !== 'undefined') {
    params.set('callback', window.location.origin);
  }
  return `${AUTHORIZED_GOOGLE_RELAY_ORIGIN}/?${params.toString()}`;
}

export function extractGoogleBridgeParams(): {
  active: boolean;
  code: string;
  callback: string;
} {
  if (typeof window === 'undefined') return { active: false, code: '', callback: '' };
  const params = new URLSearchParams(window.location.search);
  const active = params.get('google_bridge') === '1';
  const code = (params.get('code') || '').trim();
  const rawCallback = (params.get('callback') || '').trim();
  const safeCallback = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(rawCallback)
    ? rawCallback
    : '';
  return { active, code, callback: safeCallback };
}

export function isGooglePopupUnsupportedError(message: string): boolean {
  const lower = (message || '').toLowerCase();
  return (
    lower.includes('no está autorizado') ||
    lower.includes('unauthorized-domain') ||
    lower.includes('requested action is invalid') ||
    lower.includes('invalid-action') ||
    lower.includes('no está disponible en este entorno') ||
    lower.includes('operation-not-supported') ||
    lower.includes('ventana emergente') ||
    lower.includes('popup-blocked')
  );
}

export const initGoogleAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user && cachedAccessToken) {
      onAuthSuccess?.(user, cachedAccessToken);
    } else {
      if (!isSigningIn) {
        cachedAccessToken = null;
      }
      onAuthFailure?.();
    }
  });
};

export async function googleSignIn(): Promise<{ user: User; accessToken: string }> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const token = credential?.accessToken || (await result.user.getIdToken());
    if (!token) {
      throw new Error('No se obtuvo token de acceso de Google.');
    }
    cachedAccessToken = token;
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    const rawMsg = ((err as Error)?.message || '').toLowerCase();
    if (code === 'auth/popup-closed-by-user') {
      throw new Error('Se cerró la ventana de Google antes de completar el inicio de sesión.');
    }
    if (code === 'auth/popup-blocked') {
      throw new Error(
        'El navegador bloqueó la ventana emergente de Google. Usa "Abrir Google en Chrome / Brave" abajo o entra con tu correo/usuario y contraseña.'
      );
    }
    if (code === 'auth/unauthorized-domain') {
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
      throw new Error(
        `El dominio (${host}) no está autorizado en Firebase Auth para Google. Usa "Abrir Google en Chrome / Brave" abajo o entra con tu correo/usuario y contraseña.`
      );
    }
    if (
      code === 'auth/invalid-action' ||
      code === 'auth/operation-not-supported-in-this-environment' ||
      code === 'auth/web-storage-unsupported' ||
      code === 'auth/internal-error' ||
      rawMsg.includes('requested action is invalid') ||
      rawMsg.includes('invalid-action')
    ) {
      throw new Error(
        'Este dispositivo o navegador interno no permite abrir la ventana emergente de Google. Usa "Abrir Google en Chrome / Brave" abajo o entra con tu correo/usuario y contraseña.'
      );
    }
    throw err;
  } finally {
    isSigningIn = false;
  }
}

export function getGoogleAccessToken(): string | null {
  return cachedAccessToken;
}

export async function logoutGoogle(): Promise<void> {
  cachedAccessToken = null;
  await auth.signOut().catch(() => {});
}
