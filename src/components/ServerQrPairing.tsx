import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import {
  Camera,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  ImagePlus,
  QrCode,
  Share2,
  Smartphone,
  X,
} from 'lucide-react';
import {
  buildPairingPayload,
  buildTailscaleShareMessage,
  isTailscaleHost,
  parsePairingPayload,
  TAILSCALE_ANDROID_URL,
  TAILSCALE_WINDOWS_URL,
  type ParsedPairingPayload,
} from '../lib/serverConnection';

interface ServerQrPairingProps {
  /** Active or typed server URL fallback */
  currentUrl: string;
  /** Detected Tailscale URLs on this server (preferred for remote pairing) */
  tailscaleUrls: string[];
  /** Detected local Wi-Fi URLs on this server */
  lanUrls: string[];
  /** Optional company context embedded in QR so tablets remember the company too */
  companyId?: string;
  companyName?: string;
  /** Triggered after user scans a valid QR code or picks a QR screenshot */
  onScanned: (payload: ParsedPairingPayload) => void;
}

export const ServerQrPairing: React.FC<ServerQrPairingProps> = ({
  currentUrl,
  tailscaleUrls,
  lanUrls,
  companyId,
  companyName,
  onScanned,
}) => {
  const candidates = useMemo(() => {
    const list: Array<{ url: string; label: string; isTs: boolean }> = [];
    const seen = new Set<string>();
    const add = (raw: string, label: string, isTs: boolean) => {
      const clean = raw.trim().replace(/\/+$/, '');
      if (!clean || seen.has(clean)) return;
      seen.add(clean);
      list.push({ url: clean, label, isTs });
    };
    for (const u of tailscaleUrls) add(u, 'Tailscale (IP fija remota)', true);
    if (currentUrl && /^https?:\/\//i.test(currentUrl.trim())) {
      const isTs = isTailscaleHost(currentUrl);
      const isLocal = /localhost|127\.0\.0\.1/i.test(currentUrl);
      if (!isLocal) add(currentUrl, isTs ? 'Tailscale (IP fija remota)' : 'Servidor activo', isTs);
    }
    for (const u of lanUrls) add(u, 'Wi-Fi Local', false);
    return list;
  }, [tailscaleUrls, lanUrls, currentUrl]);

  const [selectedUrl, setSelectedUrl] = useState('');
  const [qrOpen, setQrOpen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [shareFeedback, setShareFeedback] = useState('');
  const [inlineScanError, setInlineScanError] = useState('');

  // Live QR Scanner state
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerError, setScannerError] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const handledRef = useRef(false);

  const effectiveUrl = useMemo(() => {
    if (selectedUrl && candidates.some((c) => c.url === selectedUrl)) return selectedUrl;
    return candidates[0]?.url || currentUrl.trim();
  }, [selectedUrl, candidates, currentUrl]);

  const pairingPayload = useMemo(
    () => buildPairingPayload(effectiveUrl, { companyId, companyName }),
    [effectiveUrl, companyId, companyName]
  );

  // Generate QR data URL locally (100% offline, zero external API calls)
  useEffect(() => {
    if (!qrOpen || !pairingPayload) {
      setQrDataUrl('');
      return;
    }
    let active = true;
    void QRCode.toDataURL(pairingPayload, {
      width: 280,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [qrOpen, pairingPayload]);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const handleParsedText = useCallback(
    (rawText: string) => {
      if (handledRef.current) return false;
      const parsed = parsePairingPayload(rawText);
      if (!parsed?.url) return false;
      handledRef.current = true;
      try {
        if (navigator.vibrate) navigator.vibrate(90);
      } catch {
        // ignore vibration error
      }
      stopCamera();
      setScannerOpen(false);
      onScanned(parsed);
      return true;
    },
    [onScanned, stopCamera]
  );

  useEffect(() => {
    if (!scannerOpen) {
      stopCamera();
      return;
    }
    handledRef.current = false;
    setScannerError('');

    let cancelled = false;
    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setScannerError(
          'Este equipo no tiene cámara disponible o el navegador bloqueó el acceso. Puedes subir una captura del QR o escribir la IP manualmente.'
        );
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();

        const scanFrame = () => {
          if (cancelled || handledRef.current) return;
          const v = videoRef.current;
          const c = canvasRef.current;
          if (v && c && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
            c.width = v.videoWidth;
            c.height = v.videoHeight;
            const ctx = c.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, c.width, c.height);
              const imgData = ctx.getImageData(0, 0, c.width, c.height);
              const decoded = jsQR(imgData.data, imgData.width, imgData.height, {
                inversionAttempts: 'attemptBoth',
              });
              if (decoded?.data && handleParsedText(decoded.data)) {
                return;
              }
            }
          }
          rafRef.current = requestAnimationFrame(scanFrame);
        };
        rafRef.current = requestAnimationFrame(scanFrame);
      } catch {
        if (!cancelled) {
          setScannerError(
            'No se pudo abrir la cámara. Verifica el permiso de cámara en Android/navegador, sube una imagen del QR o escribe la IP manualmente.'
          );
        }
      }
    };
    void start();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [scannerOpen, handleParsedText, stopCamera]);

  const handleScanImageFile = (file: File | null) => {
    if (!file) return;
    setScannerError('');
    setInlineScanError('');
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const decoded = jsQR(imgData.data, imgData.width, imgData.height, {
          inversionAttempts: 'attemptBoth',
        });
        if (!decoded?.data || !handleParsedText(decoded.data)) {
          const msg =
            'No se encontró un código QR válido en esa imagen. Asegúrate de subir la imagen completa y nítida del QR generado.';
          if (scannerOpen) {
            setScannerError(msg);
          } else {
            setInlineScanError(msg);
          }
        }
      };
      img.onerror = () => {
        const msg = 'No se pudo leer la imagen seleccionada.';
        if (scannerOpen) setScannerError(msg);
        else setInlineScanError(msg);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  const handleDownloadQr = () => {
    if (!qrDataUrl) return;
    try {
      const a = document.createElement('a');
      const safeName = (companyName || 'cistek-erp').replace(/[^a-z0-9_-]+/gi, '-').toLowerCase();
      a.href = qrDataUrl;
      a.download = `qr-servidor-${safeName}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setShareFeedback('Imagen QR descargada (PNG). Puedes enviarla por WhatsApp o subirla en otro equipo.');
      window.setTimeout(() => setShareFeedback(''), 3200);
    } catch {
      setShareFeedback('No se pudo descargar la imagen QR.');
    }
  };

  const handleShareIp = async () => {
    if (!effectiveUrl) return;
    const message = buildTailscaleShareMessage(effectiveUrl, companyName);
    setShareFeedback('');
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: companyName ? `Conectar a ${companyName}` : 'Conectar a CISTek ERP',
          text: message,
        });
        setShareFeedback('¡Compartido!');
        window.setTimeout(() => setShareFeedback(''), 2500);
        return;
      }
    } catch {
      // User dismissed or share unavailable — fall through to clipboard copy
    }
    try {
      await navigator.clipboard.writeText(message);
      setShareFeedback('¡Mensaje con IP copiado! Pégalo en WhatsApp.');
      window.setTimeout(() => setShareFeedback(''), 3200);
    } catch {
      setShareFeedback('Copia la dirección manualmente desde el campo de arriba.');
    }
  };

  const hasValidShareUrl = Boolean(effectiveUrl && /^https?:\/\//i.test(effectiveUrl));

  return (
    <div className="space-y-2">
      {/* Hidden shared file input for direct QR image upload on both PC and Android */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0] || null;
          e.target.value = '';
          handleScanImageFile(file);
        }}
      />

      {/* Primary QR + Camera Scan + Image Upload + Share action bar */}
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        <button
          type="button"
          onClick={() => setQrOpen((v) => !v)}
          disabled={!hasValidShareUrl}
          className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border px-2 text-[11px] font-bold transition-colors disabled:opacity-45 ${
            qrOpen
              ? 'border-blue-600 bg-blue-600 text-white'
              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
          }`}
        >
          <QrCode className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{qrOpen ? 'Ocultar QR' : 'Generar QR'}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setInlineScanError('');
            setScannerOpen(true);
          }}
          className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-500/10 px-2 text-[11px] font-bold text-blue-700 transition-colors hover:bg-blue-500/20 dark:text-blue-300"
        >
          <Camera className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Cámara QR</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setInlineScanError('');
            fileInputRef.current?.click();
          }}
          className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-2 text-[11px] font-bold text-indigo-700 transition-colors hover:bg-indigo-500/20 dark:text-indigo-300"
        >
          <ImagePlus className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Subir QR</span>
        </button>

        <button
          type="button"
          onClick={() => void handleShareIp()}
          disabled={!hasValidShareUrl}
          className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2 text-[11px] font-bold text-emerald-700 transition-colors hover:bg-emerald-500/20 disabled:opacity-45 dark:text-emerald-300"
        >
          <Share2 className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Compartir</span>
        </button>
      </div>

      {inlineScanError && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
          {inlineScanError}
        </div>
      )}

      {shareFeedback && (
        <div className="flex items-center gap-1.5 rounded-lg bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{shareFeedback}</span>
        </div>
      )}

      {/* QR Code Card (PC → Android / Tablet) */}
      {qrOpen && hasValidShareUrl && (
        <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3 text-center shadow-xs dark:border-slate-700 dark:bg-slate-900">
          {candidates.length > 1 && (
            <div className="flex flex-wrap justify-center gap-1">
              {candidates.map((c) => {
                const active = effectiveUrl === c.url;
                return (
                  <button
                    key={c.url}
                    type="button"
                    onClick={() => setSelectedUrl(c.url)}
                    className={`rounded-md border px-2 py-0.5 text-[10px] font-bold transition-colors ${
                      active
                        ? 'border-emerald-600 bg-emerald-600 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {c.isTs ? 'Tailscale' : 'Wi-Fi Local'}
                  </button>
                );
              })}
            </div>
          )}

          <div className="mx-auto flex h-[210px] w-[210px] items-center justify-center rounded-xl border border-slate-200 bg-white p-2 shadow-inner">
            {qrDataUrl ? (
              <img src={qrDataUrl} alt="Código QR del servidor" className="h-full w-full object-contain" />
            ) : (
              <span className="text-[11px] text-slate-400">Generando QR...</span>
            )}
          </div>

          <div className="space-y-1">
            <div className="text-[11px] font-bold text-slate-800 dark:text-slate-100">
              Escanea este QR desde tu celular o tablet Android
            </div>
            <div className="flex items-center justify-center gap-1.5 font-mono text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
              <span className="truncate">{effectiveUrl}</span>
              <button
                type="button"
                title="Copiar IP"
                onClick={() => {
                  void navigator.clipboard.writeText(effectiveUrl).catch(() => {});
                  setShareFeedback('IP copiada al portapapeles.');
                  window.setTimeout(() => setShareFeedback(''), 2000);
                }}
                className="rounded p-0.5 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Copy className="h-3 w-3" />
              </button>
            </div>
            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              Al escanearlo desde el celular (o subir la imagen en PC/Android) se conectará y guardará esta IP fija automáticamente en ese dispositivo.
            </p>
            <div className="pt-1">
              <button
                type="button"
                disabled={!qrDataUrl}
                onClick={handleDownloadQr}
                className="inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 text-[11px] font-bold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Descargar Imagen QR (PNG)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 1-tap Tailscale Install Links */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-slate-200 bg-white/70 px-2.5 py-2 text-[10.5px] dark:border-slate-800 dark:bg-slate-900/60">
        <span className="flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-200">
          <Smartphone className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
          Instalar Tailscale:
        </span>
        <div className="flex flex-wrap gap-1.5">
          <a
            href={TAILSCALE_ANDROID_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 font-bold text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
          >
            Android / Tablet <ExternalLink className="h-2.5 w-2.5" />
          </a>
          <a
            href={TAILSCALE_WINDOWS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-0.5 font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            PC Windows <ExternalLink className="h-2.5 w-2.5" />
          </a>
        </div>
      </div>

      {/* Built-in Live QR Scanner Modal */}
      {scannerOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm space-y-3 rounded-2xl border border-slate-700 bg-slate-950 p-4 text-white shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold">
                <QrCode className="h-4 w-4 text-emerald-400" />
                <span>Escanear QR del Servidor</span>
              </div>
              <button
                type="button"
                onClick={() => setScannerOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="relative aspect-square w-full overflow-hidden rounded-xl border border-slate-800 bg-black">
              <video
                ref={videoRef}
                playsInline
                muted
                className="h-full w-full object-cover"
              />
              <canvas ref={canvasRef} className="hidden" />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-48 w-48 rounded-2xl border-2 border-emerald-400/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
              </div>
            </div>

            {scannerError ? (
              <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
                {scannerError}
              </p>
            ) : (
              <p className="text-center text-[11px] text-slate-300">
                Apunta la cámara al código QR mostrado en la PC servidor. Se conectará y guardará la IP automáticamente.
              </p>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 text-xs font-semibold text-slate-200 hover:bg-slate-800"
              >
                <ImagePlus className="h-4 w-4" />
                <span>Subir captura QR</span>
              </button>
              <button
                type="button"
                onClick={() => setScannerOpen(false)}
                className="min-h-[40px] rounded-xl bg-slate-800 px-4 text-xs font-semibold text-white hover:bg-slate-700"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
