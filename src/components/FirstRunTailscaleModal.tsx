import React, { useEffect, useState } from 'react';
import { CheckCircle2, Server, ShieldCheck, X } from 'lucide-react';
import {
  getCustomServerBaseUrl,
  getEffectiveServerOrigin,
  getSharedTailscaleUrl,
  getTunnelHeaders,
  isTailscaleHost,
  normalizeBaseUrl,
  setCustomServerBaseUrl,
  setSharedTailscaleUrl,
  testServerConnection,
} from '../lib/serverConnection';
import type { PublicCompany } from '../types/erp';
import { ServerQrPairing } from './ServerQrPairing';

const WIZARD_KEY_PREFIX = 'cistek_server_wizard_done:';

export function isTailscaleWizardDone(companyId: string): boolean {
  try {
    return localStorage.getItem(`${WIZARD_KEY_PREFIX}${companyId}`) === '1';
  } catch {
    return true;
  }
}

export function markTailscaleWizardDone(companyId: string): void {
  try {
    localStorage.setItem(`${WIZARD_KEY_PREFIX}${companyId}`, '1');
  } catch {
    // ignore storage errors
  }
}

interface FirstRunTailscaleModalProps {
  company: PublicCompany;
  userRole: string;
  onNotify: (title: string, msg: string) => void;
}

export const FirstRunTailscaleModal: React.FC<FirstRunTailscaleModalProps> = ({
  company,
  userRole,
  onNotify,
}) => {
  const isAdmin = userRole === 'admin' || userRole === 'creador';
  const [open, setOpen] = useState(false);
  const [serverUrl, setServerUrl] = useState(
    () => getCustomServerBaseUrl() || getSharedTailscaleUrl(company?.id)
  );
  const [tailscaleUrls, setTailscaleUrls] = useState<string[]>([]);
  const [lanUrls, setLanUrls] = useState<string[]>([]);
  const [testing, setTesting] = useState(false);
  const [msg, setMsg] = useState('');
  const [msgOk, setMsgOk] = useState(true);
  const [mixedBlockedUrl, setMixedBlockedUrl] = useState('');

  useEffect(() => {
    if (!isAdmin || !company?.id) return;
    if (isTailscaleWizardDone(company.id)) return;
    if (isTailscaleHost(getCustomServerBaseUrl())) {
      markTailscaleWizardDone(company.id);
      return;
    }
    setOpen(true);
    const origin = getEffectiveServerOrigin();
    fetch(`${origin}/api/server-info`, { headers: getTunnelHeaders(origin) })
      .then((r) =>
        r.ok && (r.headers.get('content-type') || '').includes('application/json') ? r.json() : null
      )
      .then((d: { lanUrls?: string[]; tailscaleUrls?: string[] } | null) => {
        if (d?.lanUrls) setLanUrls(d.lanUrls);
        if (d?.tailscaleUrls) {
          setTailscaleUrls(d.tailscaleUrls);
          if (d.tailscaleUrls.length > 0 && !getCustomServerBaseUrl()) {
            setServerUrl(d.tailscaleUrls[0]);
          }
        }
      })
      .catch(() => {});
  }, [isAdmin, company?.id]);

  if (!open) return null;

  const handleSkip = () => {
    markTailscaleWizardDone(company.id);
    setOpen(false);
    onNotify(
      'Modo local guardado',
      'Puedes conectar o cambiar tu IP de Tailscale en cualquier momento desde Preferencias → Sincronización.'
    );
  };

  const handleConnect = async (overrideUrl?: string) => {
    const raw = (overrideUrl !== undefined ? overrideUrl : serverUrl).trim();
    if (!raw) {
      setMsgOk(false);
      setMsg('Ingresa la IP de tu servidor (ej. 100.x.x.x) o pulsa "Omitir" para usar solo este equipo.');
      return;
    }
    setTesting(true);
    setMsg('');
    setMixedBlockedUrl('');
    try {
      const result = await testServerConnection(raw);
      if (!result.ok) {
        setMsgOk(false);
        setMsg(result.error || 'No se pudo conectar con esa dirección.');
        if (result.mixedContentBlocked) {
          setMixedBlockedUrl(result.origin);
        }
        return;
      }
      setCustomServerBaseUrl(result.origin);
      if (result.isTailscale) setSharedTailscaleUrl(result.origin, company.id);
      setServerUrl(result.origin);
      if (result.lanUrls.length > 0) setLanUrls(result.lanUrls);
      if (result.tailscaleUrls.length > 0) setTailscaleUrls(result.tailscaleUrls);
      markTailscaleWizardDone(company.id);
      setMsgOk(true);
      setMsg(`¡Conectado a ${result.origin}! Quedó guardado para esta empresa.`);
      window.setTimeout(() => {
        setOpen(false);
        onNotify('Servidor Tailscale guardado', `Conectado a ${result.origin}.`);
      }, 650);
    } finally {
      setTesting(false);
    }
  };

  const handleSaveForQrOnly = () => {
    const origin = normalizeBaseUrl(mixedBlockedUrl || serverUrl);
    if (!origin) return;
    setSharedTailscaleUrl(origin, company.id);
    setServerUrl(origin);
    setMixedBlockedUrl('');
    markTailscaleWizardDone(company.id);
    setMsgOk(true);
    setMsg(`IP ${origin} guardada para QR y Compartir. Ya puedes usar "Mostrar QR" o "Compartir IP" para conectar tu Android/tablet.`);
    onNotify('IP Tailscale guardada para QR', `Lista para compartir: ${origin}`);
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
      <div className="cistek-panel-menu max-h-[92vh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <Server className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Conectar Red Privada (Opcional)
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Configuración inicial para <strong>{company.nombre}</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSkip}
            aria-label="Cerrar y omitir"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 text-[11px] text-slate-700 dark:text-slate-200">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <p>
            Cada empresa usa su <strong>propia cuenta de Tailscale</strong> (privada e independiente de otros negocios). Si usarás el ERP solo en este equipo, pulsa <strong>Omitir</strong>; podrás agregar la IP después en <em>Preferencias</em>.
          </p>
        </div>

        {tailscaleUrls.length > 0 && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-50/70 p-2.5 text-[11px] dark:bg-emerald-950/30">
            <div className="flex items-center gap-1.5 font-bold text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>IP fija Tailscale detectada en esta PC:</span>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {tailscaleUrls.map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => setServerUrl(u)}
                  className="rounded-lg border border-emerald-500/40 bg-white px-2.5 py-1 font-mono text-[11px] font-semibold text-emerald-700 dark:bg-slate-900 dark:text-emerald-300"
                >
                  {u}
                </button>
              ))}
            </div>
          </div>
        )}

        <ServerQrPairing
          currentUrl={serverUrl || getEffectiveServerOrigin()}
          tailscaleUrls={tailscaleUrls}
          lanUrls={lanUrls}
          companyId={company.id}
          companyName={company.nombre}
          onScanned={(payload) => {
            void handleConnect(payload.url);
          }}
        />

        <div className="space-y-1.5">
          <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            IP de tu cuenta Tailscale (o deja vacío si solo usarás este equipo)
          </label>
          <input
            type="text"
            value={serverUrl}
            onChange={(e) => setServerUrl(e.target.value)}
            onBlur={() => {
              if (serverUrl.trim()) setServerUrl(normalizeBaseUrl(serverUrl));
            }}
            placeholder="Ej. 100.x.x.x (el puerto :3000 se agrega solo)"
            className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
          />
        </div>

        {msg && (
          <div
            className={`space-y-2 rounded-xl border px-3 py-2.5 text-[11px] font-medium ${
              msgOk
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'
            }`}
          >
            <p className="leading-relaxed">{msg}</p>
            {mixedBlockedUrl && (
              <div className="flex flex-wrap gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={handleSaveForQrOnly}
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                >
                  Guardar IP para QR / Compartir
                </button>
              </div>
            )}
          </div>
        )}

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            disabled={testing}
            onClick={handleSkip}
            className="min-h-[44px] flex-1 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Omitir (solo este equipo)
          </button>
          <button
            type="button"
            disabled={testing}
            onClick={() => void handleConnect()}
            className="min-h-[44px] flex-1 rounded-xl bg-blue-600 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {testing ? 'Probando...' : 'Guardar y Conectar'}
          </button>
        </div>
      </div>
    </div>
  );
};
