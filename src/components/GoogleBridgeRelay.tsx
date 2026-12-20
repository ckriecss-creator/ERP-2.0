import React, { useState } from 'react';
import { CheckCircle2, Copy, ExternalLink, ShieldCheck } from 'lucide-react';
import { extractGoogleBridgeParams, googleSignIn } from '../lib/googleAuth';

export const GoogleBridgeRelay: React.FC = () => {
  const { code, callback } = extractGoogleBridgeParams();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [email, setEmail] = useState('');
  const [autoSent, setAutoSent] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleContinueWithGoogle = async () => {
    setBusy(true);
    setError('');
    try {
      const { user, accessToken: token } = await googleSignIn();
      setAccessToken(token);
      setEmail(user.email || '');

      if (callback && code) {
        try {
          const res = await fetch(`${callback}/api/auth/google-browser/complete`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code, accessToken: token }),
          });
          if (res.ok) {
            setAutoSent(true);
          }
        } catch {
          // Fallback: user can copy/paste the token manually
        }
      }
    } catch (err) {
      setError((err as Error).message || 'No se pudo completar el inicio de sesión con Google.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyToken = async () => {
    if (!accessToken) return;
    try {
      await navigator.clipboard.writeText(accessToken);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Fallback ignored; user can select from textarea
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-8 text-slate-100">
      <div className="w-full max-w-md space-y-5 rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-xl sm:p-8">
        <div className="flex items-center gap-3">
          <img
            src="/cistek-logo.png"
            alt="CISTek's ERP"
            className="h-12 w-12 rounded-xl object-cover shadow-md"
          />
          <div>
            <h1 className="text-lg font-bold text-white">CISTek&apos;s ERP</h1>
            <p className="text-xs text-slate-400">Inicio seguro con Google en navegador externo</p>
          </div>
        </div>

        <div className="flex items-start gap-2.5 rounded-xl border border-blue-500/30 bg-blue-500/10 p-3 text-xs text-blue-200">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-blue-400" />
          <p className="leading-relaxed">
            Autoriza tu cuenta de Google aquí en Chrome, Brave o Edge para entrar de forma segura a tu
            app de <strong>PC</strong> o <strong>Android</strong>.
          </p>
        </div>

        {error && (
          <div className="rounded-xl border border-red-900/60 bg-red-950/50 px-3.5 py-2.5 text-xs font-medium text-red-300">
            {error}
          </div>
        )}

        {!accessToken ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleContinueWithGoogle()}
            className="flex min-h-[48px] w-full items-center justify-center gap-3 rounded-xl border border-slate-700 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-100 disabled:opacity-60"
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
            <span>{busy ? 'Conectando con Google...' : 'Continuar con Google'}</span>
          </button>
        ) : (
          <div className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <div className="space-y-1">
                <div className="font-bold">
                  ¡Sesión autorizada{email ? ` (${email})` : ''}!
                </div>
                {autoSent ? (
                  <p>
                    Se envió automáticamente a tu PC. Regresa a la ventana de CISTek&apos;s ERP y
                    ya entrarás solo. Puedes cerrar esta pestaña.
                  </p>
                ) : (
                  <p>
                    Copia el código de sesión de abajo y pégalo en tu app de{' '}
                    <strong>PC</strong> o <strong>Android</strong>.
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-300">
                Código de sesión de Google (solo uso temporal)
              </label>
              <textarea
                readOnly
                rows={3}
                value={accessToken}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 font-mono text-[11px] text-emerald-300 outline-none"
              />
              <button
                type="button"
                onClick={() => void handleCopyToken()}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white transition-colors hover:bg-emerald-700"
              >
                <Copy className="h-4 w-4" />
                <span>{copied ? '¡Código copiado!' : 'Copiar código de sesión'}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setAccessToken('');
                setAutoSent(false);
                setEmail('');
                setCopied(false);
              }}
              className="flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl border border-slate-700 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Usar otra cuenta de Google</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
