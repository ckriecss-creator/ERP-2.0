import React, { useEffect, useState } from 'react';
import { QrCode, RefreshCw, Server, ShieldCheck } from 'lucide-react';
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
import { markTailscaleWizardDone } from './FirstRunTailscaleModal';
import { ServerQrPairing } from './ServerQrPairing';

interface TailscaleConfigSectionProps {
  company: PublicCompany;
  notify: (title: string, msg: string) => void;
}

export const TailscaleConfigSection: React.FC<TailscaleConfigSectionProps> = ({
  company,
  notify,
}) => {
  const [serverUrl, setServerUrl] = useState(
    () => getCustomServerBaseUrl() || getSharedTailscaleUrl(company.id)
  );
  const [tailscaleUrls, setTailscaleUrls] = useState<string[]>([]);
  const [lanUrls, setLanUrls] = useState<string[]>([]);
  const [testing, setTesting] = useState(false);
  const [msg, setMsg] = useState('');
  const [msgOk, setMsgOk] = useState(true);
  const [mixedBlockedUrl, setMixedBlockedUrl] = useState('');

  const loadServerInfo = () => {
    const origin = getEffectiveServerOrigin();
    fetch(`${origin}/api/server-info`, { headers: getTunnelHeaders(origin) })
      .then((r) =>
        r.ok && (r.headers.get('content-type') || '').includes('application/json') ? r.json() : null
      )
      .then((d: { lanUrls?: string[]; tailscaleUrls?: string[] } | null) => {
        if (d?.lanUrls) setLanUrls(d.lanUrls);
        if (d?.tailscaleUrls) setTailscaleUrls(d.tailscaleUrls);
      })
      .catch(() => {});
  };

  useEffect(() => {
    setServerUrl(getCustomServerBaseUrl() || getSharedTailscaleUrl(company.id));
    loadServerInfo();
  }, [company.id]);

  const savedCustom = getCustomServerBaseUrl();
  const savedShare = getSharedTailscaleUrl(company.id);
  const isTsConnected = isTailscaleHost(savedCustom);
  const hasQrIp = isTailscaleHost(savedShare);

  const handleSaveAndTest = async (overrideUrl?: string) => {
    const raw = (overrideUrl !== undefined ? overrideUrl : serverUrl).trim();
    if (overrideUrl !== undefined) setServerUrl(raw);
    setMsg('');
    setMixedBlockedUrl('');

    if (!raw) {
      setCustomServerBaseUrl(null);
      setSharedTailscaleUrl(null, company.id);
      setMsgOk(true);
      setMsg('Se restauró al servidor local automático.');
      return;
    }

    setTesting(true);
    try {
      const result = await testServerConnection(raw);
      if (!result.ok) {
        setMsgOk(false);
        setMsg(result.error || 'No se pudo contactar ese servidor.');
        if (result.mixedContentBlocked) setMixedBlockedUrl(result.origin);
        return;
      }
      setCustomServerBaseUrl(result.origin);
      if (result.isTailscale) setSharedTailscaleUrl(result.origin, company.id);
      setServerUrl(result.origin);
      if (result.lanUrls.length > 0) setLanUrls(result.lanUrls);
      if (result.tailscaleUrls.length > 0) setTailscaleUrls(result.tailscaleUrls);
      markTailscaleWizardDone(company.id);
      setMsgOk(true);
      setMsg(`¡Conectado y guardado en ${result.origin}! Recarga la app si cambiaste de servidor.`);
      notify('IP del servidor guardada', `Conectado a ${result.origin}.`);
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
    setMsg(
      `IP ${origin} guardada para generar QR y compartir. Usa "Generar QR" para descargar la imagen PNG o escanearla desde tu celular/tablet.`
    );
    notify('IP guardada para QR', `Lista para escanear o compartir: ${origin}`);
  };

  return (
    <section className="space-y-4 rounded-2xl border border-emerald-500/35 bg-white p-5 shadow-xs dark:border-emerald-500/30 dark:bg-slate-900">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
            <QrCode className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Conexión Red Privada Tailscale, IP Manual y QR (PC / Android)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Si omitiste la configuración inicial, agrega aquí tu IP de Tailscale, genera el código QR o escanéalo por cámara / imagen.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`rounded-full px-3 py-1 text-[11px] font-bold ${
              isTsConnected
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : hasQrIp
                ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            {isTsConnected
              ? 'Tailscale Conectado'
              : hasQrIp
              ? 'IP para QR Guardada'
              : 'Modo Local'}
          </span>
          <button
            type="button"
            onClick={loadServerInfo}
            title="Volver a detectar IPs de este equipo"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="flex items-start gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3 text-xs text-slate-700 dark:text-slate-200">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        <p>
          Cada empresa utiliza su <strong>propia cuenta de Tailscale</strong>. Para conectar celulares, tablets u otra PC: escribe tu IP fija (<span className="font-mono">100.x.x.x</span>), pulsa <strong>Generar QR</strong> (puedes descargarlo en PNG), o usa <strong>Cámara QR / Subir QR</strong> en el dispositivo que vas a vincular.
        </p>
      </div>

      {/* Detected IPs */}
      {(tailscaleUrls.length > 0 || lanUrls.length > 0) && (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {tailscaleUrls.length > 0 && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-50/60 p-3 text-xs dark:bg-emerald-950/20">
              <div className="mb-1.5 font-bold text-emerald-700 dark:text-emerald-300">
                IP fija Tailscale detectada en esta PC:
              </div>
              <div className="flex flex-wrap gap-1.5">
                {tailscaleUrls.map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => setServerUrl(u)}
                    className="rounded-lg border border-emerald-500/40 bg-white px-2.5 py-1 font-mono text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50 dark:bg-slate-900 dark:text-emerald-300"
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>
          )}
          {lanUrls.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950">
              <div className="mb-1.5 font-bold text-slate-700 dark:text-slate-200">
                IP local (mismo Wi-Fi):
              </div>
              <div className="flex flex-wrap gap-1.5">
                {lanUrls.map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => setServerUrl(u)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-[11px] font-semibold text-blue-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-blue-400"
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Manual IP Entry */}
      <div className="space-y-2">
        <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
          <Server className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
          <span>IP asignada del servidor (manual — el puerto :3000 se agrega solo)</span>
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={serverUrl}
            onChange={(e) => setServerUrl(e.target.value)}
            onBlur={() => {
              if (serverUrl.trim()) setServerUrl(normalizeBaseUrl(serverUrl));
            }}
            placeholder="Ej. 100.64.73.60 o http://100.64.73.60:3000"
            className="min-h-[42px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
          />
          <button
            type="button"
            disabled={testing}
            onClick={() => void handleSaveAndTest()}
            className="min-h-[42px] rounded-xl bg-blue-600 px-4 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {testing ? 'Probando...' : 'Probar y Guardar'}
          </button>
          <button
            type="button"
            disabled={testing}
            onClick={() => {
              setServerUrl('');
              setCustomServerBaseUrl(null);
              setSharedTailscaleUrl(null, company.id);
              setMixedBlockedUrl('');
              setMsgOk(true);
              setMsg('Restaurado a modo local automático.');
            }}
            className="min-h-[42px] rounded-xl border border-slate-300 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Restaurar Local
          </button>
        </div>
      </div>

      {msg && (
        <div
          className={`space-y-2 rounded-xl border px-3 py-2.5 text-xs font-medium ${
            msgOk
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'
          }`}
        >
          <p className="leading-relaxed">{msg}</p>
          {mixedBlockedUrl && (
            <button
              type="button"
              onClick={handleSaveForQrOnly}
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
            >
              Guardar IP para QR / Compartir
            </button>
          )}
        </div>
      )}

      {/* Full QR Generator + PNG Download + Live Camera Scan + Direct Image Upload + Share */}
      <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
        <div className="mb-2 text-xs font-bold text-slate-700 dark:text-slate-200">
          Generador y Escáner de QR (cámara o subir imagen)
        </div>
        <ServerQrPairing
          currentUrl={serverUrl || getEffectiveServerOrigin()}
          tailscaleUrls={tailscaleUrls}
          lanUrls={lanUrls}
          companyId={company.id}
          companyName={company.nombre}
          onScanned={(payload) => {
            if (payload.companyId && payload.companyName) {
              try {
                localStorage.setItem(
                  'cistek_remembered_company',
                  JSON.stringify({ id: payload.companyId, nombre: payload.companyName })
                );
              } catch {
                // ignore storage error
              }
            }
            void handleSaveAndTest(payload.url);
          }}
        />
      </div>
    </section>
  );
};
