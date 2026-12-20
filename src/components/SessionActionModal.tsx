import React, { useState } from 'react';
import { Coffee, LogOut, Play, Power, X } from 'lucide-react';
import type { BreakStatus } from '../types/erp';

interface SessionActionModalProps {
  open: boolean;
  myBreak?: BreakStatus;
  onStartBreak: (motivo: string) => Promise<void>;
  onEndBreak: () => Promise<void>;
  onLogout: () => void;
  onExitApp: () => void;
  onClose: () => void;
}

const BREAK_OPTIONS = ['Comida', 'Descanso', 'Permiso', 'Otro'] as const;

export const SessionActionModal: React.FC<SessionActionModalProps> = ({
  open,
  myBreak,
  onStartBreak,
  onEndBreak,
  onLogout,
  onExitApp,
  onClose,
}) => {
  const [selectedReason, setSelectedReason] = useState<(typeof BREAK_OPTIONS)[number]>('Comida');
  const [customReason, setCustomReason] = useState('');
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const handleBreakSubmit = async () => {
    setBusy(true);
    try {
      const finalReason =
        selectedReason === 'Otro' && customReason.trim()
          ? `Otro: ${customReason.trim()}`
          : selectedReason;
      await onStartBreak(finalReason);
      setCustomReason('');
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const handleResume = async () => {
    setBusy(true);
    try {
      await onEndBreak();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Break, Sesión y Salida
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* BREAK SECTION */}
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900/50 dark:bg-amber-950/30">
          <div className="mb-2 flex items-center gap-2 text-sm font-bold text-amber-700 dark:text-amber-300">
            <Coffee className="h-4 w-4" />
            <span>{myBreak ? 'Actualmente en Break' : 'Tomar un Break'}</span>
          </div>

          {myBreak ? (
            <div className="space-y-3">
              <p className="text-xs text-amber-900 dark:text-amber-200">
                Motivo: <strong>{myBreak.motivo}</strong> · Salida: {myBreak.hora_salida}
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleResume()}
                className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                <Play className="h-4 w-4" />
                <span>Finalizar Break y Reanudar</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 gap-1.5">
                {BREAK_OPTIONS.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setSelectedReason(opt)}
                    className={`min-h-[38px] rounded-xl border text-xs font-semibold transition-colors ${
                      selectedReason === opt
                        ? 'border-amber-500 bg-amber-500 text-slate-950'
                        : 'border-amber-200 bg-white text-slate-700 hover:bg-amber-100/60 dark:border-amber-900/60 dark:bg-slate-900 dark:text-slate-200'
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
              {selectedReason === 'Otro' && (
                <input
                  type="text"
                  value={customReason}
                  onChange={(e) => setCustomReason(e.target.value)}
                  placeholder="Especifica el motivo del break..."
                  className="min-h-[40px] w-full rounded-xl border border-amber-300 bg-white px-3 text-xs dark:border-amber-800 dark:bg-slate-900"
                />
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleBreakSubmit()}
                className="min-h-[42px] w-full rounded-xl bg-amber-500 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-60"
              >
                Registrar Break ({selectedReason})
              </button>
            </div>
          )}
        </div>

        {/* LOGOUT & EXIT APP */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              onLogout();
            }}
            className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-red-300 bg-red-50 text-xs font-bold text-red-700 hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-950/50"
          >
            <LogOut className="h-4 w-4" />
            <span>Cerrar Sesión</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onExitApp();
            }}
            className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-red-600 text-xs font-bold text-white hover:bg-red-700"
          >
            <Power className="h-4 w-4" />
            <span>Salir del Sistema</span>
          </button>
        </div>
      </div>
    </div>
  );
};
