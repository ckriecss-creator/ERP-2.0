import React, { useState } from 'react';
import { HardDrive, RefreshCw, Trash2, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { StorageSummary } from '../types/erp';

interface StorageCleanupModalProps {
  open: boolean;
  summary: StorageSummary | null;
  isAdmin: boolean;
  loading: boolean;
  onRefresh: () => void;
  onClose: () => void;
  notify: (title: string, msg: string) => void;
}

export function formatBytesHuman(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const StorageCleanupModal: React.FC<StorageCleanupModalProps> = ({
  open,
  summary,
  isAdmin,
  loading,
  onRefresh,
  onClose,
  notify,
}) => {
  const [category, setCategory] = useState<'archivos' | 'chat' | 'alertas' | 'todo_antiguo'>('archivos');
  const [beforeDate, setBeforeDate] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() - 3);
    return d.toISOString().slice(0, 10);
  });
  const [cleaning, setCleaning] = useState(false);

  if (!open) return null;

  const runCleanup = async (
    exactDate?: string,
    overrideCategory?: 'archivos' | 'chat' | 'alertas' | 'todo_antiguo'
  ) => {
    const targetCategory = overrideCategory ?? category;
    setCleaning(true);
    try {
      const res = await apiRequest<{ ok: boolean; freedBytes: number; removedItems: number }>(
        '/api/storage/cleanup',
        {
          method: 'POST',
          body: JSON.stringify(
            exactDate
              ? { category: targetCategory, exactDate }
              : { category: targetCategory, beforeDate }
          ),
        }
      );
      notify(
        'Espacio Liberado',
        `Se eliminaron ${res.removedItems} registro(s) y se liberaron ${formatBytesHuman(res.freedBytes)}.`
      );
      onRefresh();
    } catch (err) {
      notify('Error', (err as Error).message);
    } finally {
      setCleaning(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <HardDrive className="h-5 w-5 text-blue-600 dark:text-blue-400" />
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Uso de Almacenamiento y Limpieza
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onRefresh}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              title="Actualizar"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {summary ? (
          <>
            <div className="mb-5 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
              <div className="mb-2 flex items-baseline justify-between gap-2 text-sm">
                <span className="font-bold text-slate-900 dark:text-white">
                  Usado: {formatBytesHuman(summary.usedBytes)}
                </span>
                <span className="font-mono text-xs text-slate-500 tabular-nums">
                  Restante: {formatBytesHuman(summary.freeBytes)} ({(100 - summary.usedPercent).toFixed(1)}% libre)
                </span>
              </div>
              <div className="h-3 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  style={{ width: `${Math.max(2, summary.usedPercent)}%` }}
                  className={`h-full rounded-full transition-all ${
                    summary.usedPercent > 85
                      ? 'bg-red-500'
                      : summary.usedPercent > 65
                      ? 'bg-amber-500'
                      : 'bg-emerald-500'
                  }`}
                />
              </div>
              <p className="mt-2 text-[11px] text-slate-500">
                {summary.unlimited
                  ? `Cuota ilimitada · Espacio real en disco: ${formatBytesHuman(summary.diskFreeBytes)} libres de ${formatBytesHuman(summary.diskTotalBytes)}`
                  : `Cuota asignada: ${formatBytesHuman(summary.quotaBytes)}`}
              </p>
            </div>

            <div className="mb-5 space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Desglose por apartado
              </h3>
              {summary.categories.map((cat) => (
                <div
                  key={cat.key}
                  className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-white">
                        {cat.label}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {cat.items} elemento(s)
                      </div>
                    </div>
                    <span className="font-mono text-sm font-bold text-blue-600 tabular-nums dark:text-blue-400">
                      {formatBytesHuman(cat.bytes)}
                    </span>
                  </div>
                  {cat.byDate.length > 0 && (
                    <div className="mt-2 flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
                      {cat.byDate.slice(0, 10).map((b) => (
                        <div
                          key={b.date}
                          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                        >
                          <span>{b.date}:</span>
                          <span className="font-bold">{formatBytesHuman(b.bytes)}</span>
                          {isAdmin && (cat.key === 'archivos' || cat.key === 'chat' || cat.key === 'alertas') && b.date !== 'Sin fecha' && (
                            <button
                              type="button"
                              disabled={cleaning}
                              title={`Eliminar registros del ${b.date}`}
                              onClick={() => {
                                const targetCat = cat.key as 'archivos' | 'chat' | 'alertas';
                                setCategory(targetCat);
                                void runCleanup(b.date, targetCat);
                              }}
                              className="text-red-500 hover:text-red-700"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {isAdmin ? (
              <div className="space-y-3 rounded-xl border border-red-200 bg-red-50/60 p-4 dark:border-red-900/50 dark:bg-red-950/25">
                <h3 className="flex items-center gap-2 text-sm font-bold text-red-700 dark:text-red-300">
                  <Trash2 className="h-4 w-4" />
                  <span>Liberar espacio por fecha</span>
                </h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Apartado a limpiar
                    </label>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value as typeof category)}
                      className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-900"
                    >
                      <option value="archivos">Documentos y Archivos</option>
                      <option value="chat">Mensajes de Chat</option>
                      <option value="alertas">Alertas y Tareas Finalizadas</option>
                      <option value="todo_antiguo">Todos los anteriores</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Eliminar anteriores o iguales a
                    </label>
                    <input
                      type="date"
                      value={beforeDate}
                      onChange={(e) => setBeforeDate(e.target.value)}
                      className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  disabled={cleaning}
                  onClick={() => void runCleanup()}
                  className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-red-600 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>{cleaning ? 'Limpiando espacio...' : 'Liberar espacio seleccionado'}</span>
                </button>
              </div>
            ) : (
              <p className="text-center text-xs text-slate-500">
                Solo los administradores pueden ejecutar la limpieza definitiva de archivos y registros antiguos.
              </p>
            )}
          </>
        ) : (
          <div className="py-10 text-center text-sm text-slate-500">
            Calculando espacio utilizado...
          </div>
        )}
      </div>
    </div>
  );
};
