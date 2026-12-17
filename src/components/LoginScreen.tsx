import React, { useEffect, useState } from 'react';
import { Building2, CheckCircle2, KeyRound, Server, ShieldCheck, Sparkles, UserCheck } from 'lucide-react';
import { apiRequest, buildUploadUrl, setAuthToken, setCompanyToken } from '../lib/api';
import { syncCompanyToCloud } from '../lib/cloudMirror';
import { googleSignIn } from '../lib/googleAuth';
import {
  buildApiUrl,
  getCustomServerBaseUrl,
  getEffectiveServerOrigin,
  setCustomServerBaseUrl,
} from '../lib/serverConnection';
import type { PublicCompany, PublicUser, RentActivityMode } from '../types/erp';
import { PWAInstallButton } from './PWAInstallButton';

interface LoginScreenProps {
  onAuthenticated: (token: string, company: PublicCompany, user: PublicUser) => void;
}

type AuthStep = 'bootstrap' | 'company_login' | 'register' | 'renew' | 'first_admin' | 'user_login';

const REMEMBER_KEY = 'cistek_remembered_company';

function saveRememberedCompany(comp: PublicCompany): void {
  try {
    localStorage.setItem(
      REMEMBER_KEY,
      JSON.stringify({ id: comp.id, nombre: comp.nombre, correo: comp.correo, sys: comp.sys })
    );
  } catch {
    // Ignore storage limit errors
  }
}

function clearRememberedCompany(): void {
  try {
    localStorage.removeItem(REMEMBER_KEY);
  } catch {
    // Ignore
  }
}

function loadRememberedCompany(): PublicCompany | null {
  try {
    const raw = localStorage.getItem(REMEMBER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PublicCompany>;
    if (!parsed.id) return null;
    return parsed as PublicCompany;
  } catch {
    return null;
  }
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ onAuthenticated }) => {
  const [step, setStep] = useState<AuthStep>('company_login');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [rememberDevice, setRememberDevice] = useState(true);
  const [isNewTrialCompany, setIsNewTrialCompany] = useState(false);

  // Bootstrap master creator state
  const [bootEmail, setBootEmail] = useState('ckriecss@gmail.com');
  const [bootName, setBootName] = useState('Ckriecs');
  const [bootPass, setBootPass] = useState('');

  // Company state
  const [connectedCompany, setConnectedCompany] = useState<PublicCompany | null>(null);
  const [compEmail, setCompEmail] = useState('');
  const [compPass, setCompPass] = useState('');

  // Employee login state
  const [userIdentifier, setUserIdentifier] = useState('');
  const [userPass, setUserPass] = useState('');

  // Register company state
  const [regCompany, setRegCompany] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regCompPass, setRegCompPass] = useState('');
  const [regAdminUser, setRegAdminUser] = useState('');
  const [regAdminPass, setRegAdminPass] = useState('');
  const [regAdminFull, setRegAdminFull] = useState('');
  const [regAdminTel, setRegAdminTel] = useState('');
  const [regAdminEmail, setRegAdminEmail] = useState('');
  const [regAdminDir, setRegAdminDir] = useState('');
  const [regActividad, setRegActividad] = useState<RentActivityMode>('tienda');

  // Real-Time Server connection (for PC EXE & Android APK sync)
  const [serverOpen, setServerOpen] = useState(false);
  const [serverUrlInput, setServerUrlInput] = useState(() => getCustomServerBaseUrl());
  const [serverStatusMsg, setServerStatusMsg] = useState('');
  const [lanIps, setLanIps] = useState<string[]>([]);

  // First admin fallback state
  const [firstAdminName, setFirstAdminName] = useState('');
  const [firstAdminEmail, setFirstAdminEmail] = useState('');
  const [firstAdminPass, setFirstAdminPass] = useState('');

  // Renew license state
  const [renewEmail, setRenewEmail] = useState('');
  const [renewKey, setRenewKey] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiRequest<{
          masterBootstrapped: boolean;
          defaultCreatorEmail: string;
        }>('/api/auth/status');
        if (!active) return;

        if (!res.masterBootstrapped) {
          setBootEmail(res.defaultCreatorEmail || 'ckriecss@gmail.com');
          setStep('bootstrap');
          return;
        }

        const remembered = loadRememberedCompany();
        if (remembered?.id) {
          try {
            const ctx = await apiRequest<{
              companyToken: string;
              needsFirstAdmin: boolean;
              company: PublicCompany;
            }>(`/api/auth/company-context/${encodeURIComponent(remembered.id)}`);
            if (!active) return;
            setCompanyToken(ctx.companyToken);
            setConnectedCompany(ctx.company);
            saveRememberedCompany(ctx.company);
            setFirstAdminEmail(ctx.company.correo || '');
            setStep(ctx.needsFirstAdmin ? 'first_admin' : 'user_login');
          } catch (ctxErr) {
            const apiErr = ctxErr as Error & { expired?: boolean; correo?: string };
            if (apiErr.expired) {
              setRenewEmail(apiErr.correo || remembered.correo || '');
              setError(apiErr.message);
              setStep('renew');
            } else {
              clearRememberedCompany();
            }
          }
        }
      } catch {
        // Keep default login step
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleBootstrapMaster = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiRequest<{ token: string; company: PublicCompany; user: PublicUser }>(
        '/api/auth/bootstrap-master',
        {
          method: 'POST',
          body: JSON.stringify({
            correo: bootEmail,
            nombre: bootName,
            password: bootPass,
          }),
        }
      );
      setAuthToken(res.token);
      onAuthenticated(res.token, res.company, res.user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompanyLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        companyToken: string;
        needsFirstAdmin: boolean;
        company: PublicCompany;
      }>('/api/auth/company-login', {
        method: 'POST',
        body: JSON.stringify({ correo: compEmail, password: compPass }),
      });
      setCompanyToken(res.companyToken);
      setConnectedCompany(res.company);
      setIsNewTrialCompany(false);
      if (rememberDevice) saveRememberedCompany(res.company);
      else clearRememberedCompany();
      setFirstAdminEmail(res.company.correo || '');
      setStep(res.needsFirstAdmin ? 'first_admin' : 'user_login');
    } catch (err) {
      const apiErr = err as Error & { expired?: boolean; correo?: string };
      setError(apiErr.message);
      if (apiErr.expired) {
        setRenewEmail(apiErr.correo || compEmail);
        setStep('renew');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSubmitting(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/company-register', {
        method: 'POST',
        body: JSON.stringify({
          reg_nombre: regCompany,
          reg_correo: regEmail,
          reg_password: regCompPass,
          reg_admin: regAdminUser,
          reg_admin_pass: regAdminPass,
          reg_admin_fullname: regAdminFull,
          reg_admin_tel: regAdminTel,
          reg_admin_email: regAdminEmail,
          reg_admin_dir: regAdminDir,
          reg_actividad: regActividad,
        }),
      });
      setSuccess(res.message);
      setCompEmail(regEmail);
      setCompPass('');
      setStep('company_login');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateFirstAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await apiRequest('/api/auth/create-first-admin', {
        method: 'POST',
        useCompanyToken: true,
        body: JSON.stringify({
          nombre: firstAdminName,
          correo: firstAdminEmail,
          password: firstAdminPass,
        }),
      });
      if (connectedCompany && rememberDevice) {
        saveRememberedCompany(connectedCompany);
      }
      setIsNewTrialCompany(false);
      setSuccess('Administrador inicial creado. Ya puedes iniciar sesión con tu usuario y contraseña.');
      setUserIdentifier(firstAdminName);
      setStep('user_login');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRenewLicense = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiRequest<{ vencimiento: string }>('/api/auth/renew-license', {
        method: 'POST',
        body: JSON.stringify({ correo: renewEmail, key: renewKey }),
      });
      setSuccess(`Licencia renovada exitosamente hasta ${res.vencimiento}.`);
      setStep('company_login');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleUserLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiRequest<{ token: string; company: PublicCompany; user: PublicUser }>(
        '/api/auth/user-login',
        {
          method: 'POST',
          useCompanyToken: true,
          body: JSON.stringify({
            companyId: connectedCompany?.id,
            identifier: userIdentifier,
            password: userPass,
          }),
        }
      );
      if (rememberDevice) saveRememberedCompany(res.company);
      setAuthToken(res.token);
      onAuthenticated(res.token, res.company, res.user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleLogin = async () => {
    setError('');
    setSuccess('');
    setSubmitting(true);
    try {
      const { accessToken } = await googleSignIn();
      const rawRes = await fetch(buildApiUrl('/api/auth/google-login'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ companyId: connectedCompany?.id }),
      });
      const data = await rawRes.json();
      if (!rawRes.ok) {
        if (data?.expired) {
          setRenewEmail(data.correo || '');
          setStep('renew');
        }
        throw new Error(data?.error || 'Error al iniciar sesión con Google');
      }

      if (data.mode === 'user') {
        if (rememberDevice && data.company?.id !== 'master') {
          saveRememberedCompany(data.company);
        }
        void syncCompanyToCloud(data.company, {
          username: data.user?.nombre,
          role: data.user?.role,
        });
        setAuthToken(data.token);
        onAuthenticated(data.token, data.company, data.user);
      } else if (data.mode === 'company') {
        setCompanyToken(data.companyToken);
        setConnectedCompany(data.company);
        setIsNewTrialCompany(Boolean(data.isNewCompany));
        if (rememberDevice) saveRememberedCompany(data.company);
        void syncCompanyToCloud(data.company, {
          plan: data.company.plan || 'Prueba 30 Días',
          role: 'admin',
        });
        setFirstAdminEmail(data.company?.correo || '');
        setStep(data.needsFirstAdmin ? 'first_admin' : 'user_login');
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const renderGoogleButton = (label = 'Iniciar sesión con Google') => (
    <button
      type="button"
      disabled={submitting}
      onClick={handleGoogleLogin}
      className="flex min-h-[44px] w-full items-center justify-center gap-3 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 shadow-xs transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
    >
      <svg className="h-5 w-5 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
        <path
          fill="#EA4335"
          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
        />
        <path
          fill="#4285F4"
          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
        />
        <path
          fill="#FBBC05"
          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
        />
        <path
          fill="#34A853"
          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
        />
      </svg>
      <span>{label}</span>
    </button>
  );

  const handleDisconnectCompany = () => {
    clearRememberedCompany();
    setCompanyToken(null);
    setConnectedCompany(null);
    setIsNewTrialCompany(false);
    setUserIdentifier('');
    setUserPass('');
    setError('');
    setStep('company_login');
  };

  const handleTestAndSaveServer = async () => {
    setServerStatusMsg('');
    setCustomServerBaseUrl(serverUrlInput || null);
    try {
      const origin = getEffectiveServerOrigin();
      const res = await fetch(`${origin}/api/server-info`);
      if (!res.ok) throw new Error('Sin respuesta');
      const data = (await res.json()) as { lanUrls?: string[] };
      setLanIps(data.lanUrls || []);
      setServerStatusMsg(`Conectado correctamente a ${origin}`);
      window.location.reload();
    } catch {
      setServerStatusMsg('No se pudo contactar ese servidor. Verifica IP, puerto 3000 o HTTPS.');
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-200">
        <div className="text-sm font-medium">Cargando sistema...</div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col justify-between bg-slate-50 px-4 py-6 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="mx-auto flex w-full max-w-md items-center justify-between">
        <div className="flex items-center gap-2.5">
          <img
            src="/cistek-logo.png"
            alt="CISTek's ERP"
            className="h-10 w-10 rounded-xl object-cover shadow-xs"
          />
          <span className="text-lg font-bold tracking-tight">CISTek&apos;s ERP</span>
        </div>
        <PWAInstallButton compact />
      </div>

      <main className="mx-auto my-8 w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-8">
        <div className="mb-5 flex justify-center">
          {connectedCompany?.sys?.logo ? (
            <img
              src={buildUploadUrl(connectedCompany.id, connectedCompany.sys.logo)}
              alt={connectedCompany.nombre}
              className="h-20 w-20 rounded-2xl object-contain"
              referrerPolicy="no-referrer"
            />
          ) : (
            <img
              src="/cistek-logo.png"
              alt="CISTek's ERP"
              className="h-24 w-24 rounded-2xl object-cover shadow-md"
            />
          )}
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </div>
        )}
        {success && (
          <div className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{success}</span>
          </div>
        )}

        {step === 'bootstrap' && (
          <form onSubmit={handleBootstrapMaster} className="space-y-4">
            <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400">
              <ShieldCheck className="h-5 w-5" />
              <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                Configuración Inicial (Creador)
              </h1>
            </div>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Registra la cuenta maestra de Administrador General (Gmail y contraseña) para inicializar el ERP multi-empresa.
            </p>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Correo Gmail (Creador Admin General)
              </label>
              <input
                type="email"
                required
                value={bootEmail}
                onChange={(e) => setBootEmail(e.target.value)}
                placeholder="ckriecss@gmail.com"
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Nombre de Usuario
              </label>
              <input
                type="text"
                required
                value={bootName}
                onChange={(e) => setBootName(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Contraseña Maestra
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={bootPass}
                onChange={(e) => setBootPass(e.target.value)}
                placeholder="Define tu contraseña segura"
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] w-full rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60"
            >
              {submitting ? 'Inicializando...' : 'Crear Cuenta Creador e Ingresar'}
            </button>
            <div className="relative flex items-center py-1">
              <div className="grow border-t border-slate-200 dark:border-slate-800" />
              <span className="mx-3 text-[11px] font-medium text-slate-400">o acceso directo</span>
              <div className="grow border-t border-slate-200 dark:border-slate-800" />
            </div>
            {renderGoogleButton('Entrar con Google (Ckriecs)')}
          </form>
        )}

        {step === 'company_login' && (
          <form onSubmit={handleCompanyLogin} className="space-y-4">
            <div>
              <h1 className="text-xl font-bold text-slate-900 dark:text-white">Acceso Empresarial</h1>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Ingresa el correo Gmail corporativo y clave de tu sucursal.
              </p>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Correo Corporativo / Gmail
              </label>
              <input
                type="email"
                required
                value={compEmail}
                onChange={(e) => setCompEmail(e.target.value)}
                placeholder="correo@gmail.com"
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Clave de la Empresa
              </label>
              <input
                type="password"
                required
                value={compPass}
                onChange={(e) => setCompPass(e.target.value)}
                placeholder="••••••••"
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={rememberDevice}
                onChange={(e) => setRememberDevice(e.target.checked)}
              />
              <span>Recordar empresa en este equipo (después solo pedirá usuario y contraseña)</span>
            </label>
            <button
              type="submit"
              disabled={submitting}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60"
            >
              <Building2 className="h-4 w-4" />
              <span>{submitting ? 'Conectando...' : 'Conectar Sucursal'}</span>
            </button>

            <div className="relative flex items-center py-1">
              <div className="grow border-t border-slate-200 dark:border-slate-800" />
              <span className="mx-3 text-[11px] font-medium text-slate-400">o crea/entra con Google</span>
              <div className="grow border-t border-slate-200 dark:border-slate-800" />
            </div>
            {renderGoogleButton('Continuar con Google (30 días gratis si eres nuevo)')}

            <div className="flex flex-col gap-2 pt-2 text-center">
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setStep('register');
                }}
                className="min-h-[40px] text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
              >
                ¿Nueva Sucursal manual? Pruébalo Gratis 30 Días
              </button>
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setStep('renew');
                }}
                className="min-h-[40px] text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              >
                Renovar Licencia con Key
              </button>
            </div>
          </form>
        )}

        {step === 'register' && (
          <form onSubmit={handleRegisterCompany} className="space-y-3">
            <div>
              <h1 className="text-xl font-bold text-slate-900 dark:text-white">Nueva Empresa</h1>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                30 días de prueba gratuita. Configura la sucursal y tu administrador principal.
              </p>
            </div>
            <div className="max-h-[48vh] space-y-2.5 overflow-y-auto pr-1">
              <p className="pt-1 text-xs font-semibold text-blue-600 dark:text-blue-400">
                Datos de la Empresa
              </p>
              <input
                type="text"
                required
                placeholder="Nombre de la Empresa *"
                value={regCompany}
                onChange={(e) => setRegCompany(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                type="email"
                required
                placeholder="Correo Corporativo / Gmail *"
                value={regEmail}
                onChange={(e) => setRegEmail(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                type="password"
                required
                placeholder="Contraseña de la Empresa *"
                value={regCompPass}
                onChange={(e) => setRegCompPass(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              />

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Actividad / Renta Principal de la Empresa
                </label>
                <select
                  value={regActividad}
                  onChange={(e) => setRegActividad(e.target.value as RentActivityMode)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900"
                >
                  <option value="tienda">Solo Tienda (Punto de Venta e Inventario)</option>
                  <option value="restaurante">Solo Restaurante (Meseros, Cocina y Caja)</option>
                  <option value="ambas">Ambas Actividades (Pagos Distintos Tienda + Restaurante)</option>
                </select>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Si contratas ambas actividades se cobran por separado y podrás asignar usuarios exclusivos a Tienda o Restaurante.
                </p>
              </div>

              <p className="pt-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                Administrador (Usuario 1)
              </p>
              <input
                type="text"
                required
                placeholder="Nombre de Usuario *"
                value={regAdminUser}
                onChange={(e) => setRegAdminUser(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                type="password"
                required
                placeholder="Contraseña de Usuario *"
                value={regAdminPass}
                onChange={(e) => setRegAdminPass(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                type="text"
                placeholder="Nombre Completo"
                value={regAdminFull}
                onChange={(e) => setRegAdminFull(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                type="email"
                placeholder="Gmail Personal (para acceso rápido)"
                value={regAdminEmail}
                onChange={(e) => setRegAdminEmail(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                type="text"
                placeholder="Teléfono"
                value={regAdminTel}
                onChange={(e) => setRegAdminTel(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                type="text"
                placeholder="Dirección"
                value={regAdminDir}
                onChange={(e) => setRegAdminDir(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
              <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                Los datos capturados son de uso exclusivo para la operación de este sistema ERP dentro de tu empresa.
              </p>
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] w-full rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
            >
              {submitting ? 'Creando...' : 'Aceptar y Crear Empresa'}
            </button>
            <button
              type="button"
              onClick={() => setStep('company_login')}
              className="min-h-[44px] w-full rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Volver
            </button>
          </form>
        )}

        {step === 'renew' && (
          <form onSubmit={handleRenewLicense} className="space-y-4">
            <div className="flex items-center gap-2 text-amber-600">
              <KeyRound className="h-5 w-5" />
              <h1 className="text-xl font-bold text-slate-900 dark:text-white">Renovar Licencia</h1>
            </div>
            <input
              type="email"
              required
              placeholder="Correo Corporativo"
              value={renewEmail}
              onChange={(e) => setRenewEmail(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              type="text"
              required
              placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
              value={renewKey}
              onChange={(e) => setRenewKey(e.target.value.toUpperCase())}
              className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-center font-mono text-sm font-bold tracking-wider uppercase dark:border-slate-700 dark:bg-slate-950"
            />
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] w-full rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-700"
            >
              Validar Key y Renovar
            </button>
            <button
              type="button"
              onClick={() => setStep('company_login')}
              className="min-h-[44px] w-full rounded-xl border border-slate-200 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
            >
              Volver
            </button>
          </form>
        )}

        {step === 'first_admin' && (
          <form onSubmit={handleCreateFirstAdmin} className="space-y-4">
            {isNewTrialCompany && (
              <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-300">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <div className="font-bold">¡Prueba gratuita de 30 días activada!</div>
                  <div className="mt-0.5 opacity-90">
                    Crea tu primer usuario administrador para comenzar. Luego podrás añadir más empleados e emails desde Administración.
                  </div>
                </div>
              </div>
            )}
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">Crear Primer Administrador</h1>
            <input
              type="text"
              required
              placeholder="Nombre de Usuario Administrador"
              value={firstAdminName}
              onChange={(e) => setFirstAdminName(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              type="email"
              placeholder="Correo Gmail del usuario"
              value={firstAdminEmail}
              onChange={(e) => setFirstAdminEmail(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              type="password"
              required
              placeholder="Contraseña"
              value={firstAdminPass}
              onChange={(e) => setFirstAdminPass(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={rememberDevice}
                onChange={(e) => setRememberDevice(e.target.checked)}
              />
              <span>Recordar empresa en este equipo para futuros turnos</span>
            </label>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] w-full rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              Crear Administrador
            </button>
          </form>
        )}

        {step === 'user_login' && connectedCompany && (
          <form onSubmit={handleUserLogin} className="space-y-4">
            <div>
              <h1 className="text-xl font-bold text-slate-900 dark:text-white">Inicio de Turno</h1>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Sucursal: <strong className="text-slate-800 dark:text-slate-200">{connectedCompany.nombre}</strong>
                {connectedCompany.plan && (
                  <span className="ml-2 font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                    ({connectedCompany.plan})
                  </span>
                )}
              </p>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Usuario o Gmail de Empleado
              </label>
              <input
                type="text"
                required
                value={userIdentifier}
                onChange={(e) => setUserIdentifier(e.target.value)}
                placeholder="usuario o correo@gmail.com"
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Contraseña
              </label>
              <input
                type="password"
                required
                value={userPass}
                onChange={(e) => setUserPass(e.target.value)}
                placeholder="••••••••"
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={rememberDevice}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setRememberDevice(checked);
                  if (checked) saveRememberedCompany(connectedCompany);
                  else clearRememberedCompany();
                }}
              />
              <span>Recordar sucursal en este equipo (solo usuario y contraseña)</span>
            </label>
            <button
              type="submit"
              disabled={submitting}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60"
            >
              <UserCheck className="h-4 w-4" />
              <span>{submitting ? 'Verificando...' : 'Iniciar Sesión'}</span>
            </button>
            {renderGoogleButton('Entrar con Google (Gmail)')}
            <button
              type="button"
              onClick={handleDisconnectCompany}
              className="min-h-[44px] w-full rounded-xl border border-red-200 text-xs font-semibold text-red-600 hover:bg-red-50 dark:border-red-900/40 dark:text-red-400 dark:hover:bg-red-950/30"
            >
              Cambiar u Olvidar Empresa en este Equipo
            </button>
          </form>
        )}
        {/* REAL-TIME SERVER SYNC CONFIG FOR PC EXE & ANDROID */}
        <div className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              const next = !serverOpen;
              setServerOpen(next);
              if (next) {
                fetch(`${getEffectiveServerOrigin()}/api/server-info`)
                  .then((r) => (r.ok ? r.json() : null))
                  .then((d: { lanUrls?: string[] } | null) => {
                    if (d?.lanUrls) setLanIps(d.lanUrls);
                  })
                  .catch(() => {});
              }
            }}
            className="flex w-full items-center justify-center gap-2 text-xs font-semibold text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400"
          >
            <Server className="h-3.5 w-3.5" />
            <span>Conexión Servidor en Tiempo Real (PC / Android)</span>
          </button>

          {serverOpen && (
            <div className="mt-3 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950">
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                Para trabajar todos los usuarios en tiempo real entre PC EXE y Android, ingresa la dirección del servidor central o IP local:
              </p>
              {lanIps.length > 0 && (
                <div className="font-mono text-[11px] text-blue-600 dark:text-blue-400">
                  IP local de este equipo: {lanIps.join(' · ')}
                </div>
              )}
              <input
                type="text"
                value={serverUrlInput}
                onChange={(e) => setServerUrlInput(e.target.value)}
                placeholder="http://192.168.1.50:3000 o https://tu-erp.com"
                className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-900"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleTestAndSaveServer()}
                  className="min-h-[36px] flex-1 rounded-lg bg-blue-600 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  Conectar Servidor
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setServerUrlInput('');
                    setCustomServerBaseUrl(null);
                    window.location.reload();
                  }}
                  className="min-h-[36px] rounded-lg border border-slate-300 px-3 text-xs font-semibold dark:border-slate-700"
                >
                  Local
                </button>
              </div>
              {serverStatusMsg && (
                <div className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                  {serverStatusMsg}
                </div>
              )}
            </div>
          )}
        </div>
      </main>

      <footer className="text-center text-xs text-slate-500 dark:text-slate-500">
        CISTek&apos;s ERP · PC EXE &amp; Android en Tiempo Real
      </footer>
    </div>
  );
};
