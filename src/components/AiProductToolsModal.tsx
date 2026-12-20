import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  FileSpreadsheet,
  Globe,
  MessageSquare,
  Send,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { ProductAiSource, ProductItem } from '../types/erp';

interface AiProductToolsModalProps {
  open: boolean;
  initialTab?: 'chat' | 'import';
  onImported: (inv: ProductItem[]) => void;
  onClose: () => void;
  notify: (title: string, msg: string) => void;
}

interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
  sources?: ProductAiSource[];
}

export const AiProductToolsModal: React.FC<AiProductToolsModalProps> = ({
  open,
  initialTab = 'chat',
  onImported,
  onClose,
  notify,
}) => {
  const [tab, setTab] = useState<'chat' | 'import'>(initialTab);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  // Chat state
  const [messages, setMessages] = useState<ChatTurn[]>([
    {
      role: 'assistant',
      text: 'Pregúntame sobre productos de tu catálogo, compatibilidad, medidas, equivalencias o recomendaciones para tu cliente.',
    },
  ]);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);

  // Bulk import state
  const [rawText, setRawText] = useState('');
  const [fileName, setFileName] = useState('');
  const [fileMime, setFileMime] = useState('');
  const [fileBase64, setFileBase64] = useState('');
  const [defaultSup, setDefaultSup] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [preview, setPreview] = useState<Array<Partial<ProductItem>>>([]);

  if (!open) return null;

  const sendQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = question.trim();
    if (!q || asking) return;
    const nextHistory: ChatTurn[] = [...messages, { role: 'user', text: q }];
    setMessages(nextHistory);
    setQuestion('');
    setAsking(true);
    try {
      const res = await apiRequest<{ answer: string; sources: ProductAiSource[] }>(
        '/api/ai/product-chat',
        {
          method: 'POST',
          body: JSON.stringify({
            message: q,
            history: nextHistory.slice(-6).map((m) => ({ role: m.role, text: m.text })),
          }),
        }
      );
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', text: res.answer, sources: res.sources || [] },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', text: `No pude responder: ${(err as Error).message}` },
      ]);
    } finally {
      setAsking(false);
    }
  };

  const handleFilePick = (file: File | undefined) => {
    if (!file) return;
    setFileName(file.name);
    setFileMime(file.type || 'text/plain');
    if (
      file.type.startsWith('image/') ||
      file.type === 'application/pdf' ||
      file.name.toLowerCase().endsWith('.pdf')
    ) {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        const b64 = result.includes(',') ? result.split(',')[1] : result;
        setFileBase64(b64);
        setRawText('');
      };
      reader.readAsDataURL(file);
    } else {
      const reader = new FileReader();
      reader.onload = () => {
        setRawText(String(reader.result || ''));
        setFileBase64('');
      };
      reader.readAsText(file);
    }
  };

  const analyzeList = async () => {
    if (!rawText.trim() && !fileBase64) {
      notify('IA Productos', 'Sube un archivo o pega el contenido de tu lista.');
      return;
    }
    setAnalyzing(true);
    try {
      const res = await apiRequest<{ products: Array<Partial<ProductItem>> }>(
        '/api/ai/parse-product-list',
        {
          method: 'POST',
          body: JSON.stringify({
            text: rawText,
            dataBase64: fileBase64 || undefined,
            mimeType: fileMime || undefined,
            filename: fileName || 'lista.txt',
          }),
        }
      );
      setPreview(res.products || []);
      notify(
        'Análisis Completo',
        `Se detectaron ${res.products?.length || 0} producto(s). Revisa antes de importar.`
      );
    } catch (err) {
      notify('Error IA', (err as Error).message);
    } finally {
      setAnalyzing(false);
    }
  };

  const confirmImport = async () => {
    if (preview.length === 0) return;
    setImporting(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        created: number;
        updated: number;
        inventario: ProductItem[];
      }>('/api/pos/inventory/bulk', {
        method: 'POST',
        body: JSON.stringify({
          products: preview,
          proveedorDefault: defaultSup.trim() || undefined,
        }),
      });
      onImported(res.inventario || []);
      notify(
        'Importación Completada',
        `${res.created} producto(s) nuevos y ${res.updated} actualizados.`
      );
      setPreview([]);
      setRawText('');
      setFileBase64('');
      setFileName('');
      onClose();
    } catch (err) {
      notify('Error al importar', (err as Error).message);
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 backdrop-blur-sm sm:p-5">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-indigo-500" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Asistente IA de Productos
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex gap-2 border-b border-slate-200 px-5 py-2.5 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setTab('chat')}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-4 text-xs font-bold ${
              tab === 'chat'
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span>Chat Consulta (Clientes)</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('import')}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-4 text-xs font-bold ${
              tab === 'import'
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>Importar Lista con IA</span>
          </button>
        </div>

        {tab === 'chat' ? (
          <div className="flex min-h-0 flex-1 flex-col p-5">
            <div className="mb-3 flex-1 space-y-3 overflow-y-auto pr-1">
              {messages.map((m, idx) => (
                <div
                  key={idx}
                  className={`rounded-xl px-4 py-3 text-sm ${
                    m.role === 'user'
                      ? 'ml-10 bg-indigo-600 text-white'
                      : 'mr-6 border border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200'
                  }`}
                >
                  <p className="whitespace-pre-wrap leading-relaxed">{m.text}</p>
                  {m.sources && m.sources.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5 border-t border-slate-200 pt-2 dark:border-slate-800">
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-500">
                        <Globe className="h-3 w-3" />
                        Fuentes:
                      </span>
                      {m.sources.map((s) => (
                        <a
                          key={s.url}
                          href={s.url}
                          target="_blank"
                          rel="noreferrer"
                          className="max-w-[220px] truncate rounded bg-white px-2 py-0.5 text-[10px] text-blue-600 hover:underline dark:bg-slate-900 dark:text-blue-400"
                        >
                          {s.title || s.url}
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {asking && (
                <div className="mr-6 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950">
                  Consultando catálogo interno e internet...
                </div>
              )}
            </div>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {[
                '¿Qué productos están agotados (stock 0)?',
                '¿Qué producto me recomiendas en stock para cliente?',
                'Equivalencias y compatibilidad de mi producto principal',
              ].map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setQuestion(chip)}
                  className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-2.5 py-1 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-300"
                >
                  {chip}
                </button>
              ))}
            </div>
            <form onSubmit={sendQuestion} className="flex gap-2">
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ej: ¿Qué balata es compatible con Nissan Versa 2020? ¿Tenemos en stock?"
                className="min-h-[44px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="submit"
                disabled={asking || !question.trim()}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
                <span>Consultar</span>
              </button>
            </form>
          </div>
        ) : (
          <div className="flex-1 space-y-4 overflow-y-auto p-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="flex min-h-[46px] cursor-pointer items-center gap-2 rounded-xl border border-dashed border-indigo-400 bg-indigo-50/50 px-4 text-xs font-semibold text-indigo-700 hover:bg-indigo-100/60 dark:border-indigo-700 dark:bg-indigo-950/30 dark:text-indigo-300">
                <Upload className="h-4 w-4 shrink-0" />
                <span className="truncate">
                  {fileName || 'Subir CSV, TXT, JSON, PDF o Foto de lista'}
                </span>
                <input
                  type="file"
                  accept=".csv,.txt,.tsv,.json,.pdf,image/*"
                  className="hidden"
                  onChange={(e) => handleFilePick(e.target.files?.[0])}
                />
              </label>
              <input
                type="text"
                value={defaultSup}
                onChange={(e) => setDefaultSup(e.target.value)}
                placeholder="Proveedor por defecto (opcional)"
                className="min-h-[46px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            {!fileBase64 && (
              <textarea
                rows={4}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="O pega aquí filas copiadas de Excel, Eleventa, Aspel, Siigo, CONTPAQi o cualquier sistema..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            )}

            <button
              type="button"
              disabled={analyzing || (!rawText.trim() && !fileBase64)}
              onClick={() => void analyzeList()}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" />
              <span>{analyzing ? 'Analizando documento con IA...' : 'Analizar y detectar productos'}</span>
            </button>

            {preview.length > 0 && (
              <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 dark:border-emerald-900/50 dark:bg-emerald-950/20">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
                    Vista previa: {preview.length} producto(s) listos
                  </span>
                  <button
                    type="button"
                    disabled={importing}
                    onClick={() => void confirmImport()}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>{importing ? 'Importando...' : 'Confirmar e Importar'}</span>
                  </button>
                </div>
                <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                  <table className="w-full text-left text-[11px]">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                        <th className="p-2">Código</th>
                        <th className="p-2">Descripción</th>
                        <th className="p-2 text-right">Costo</th>
                        <th className="p-2 text-right">Precio</th>
                        <th className="p-2 text-right">Stock</th>
                        <th className="p-2">Proveedor</th>
                        <th className="p-2 text-right">Quitar</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {preview.map((p, i) => (
                        <tr key={`${p.codigo}_${i}`}>
                          <td className="p-2 font-mono font-bold">{p.codigo}</td>
                          <td className="p-2">{p.descripcion}</td>
                          <td className="p-2 text-right font-mono">${Number(p.costo_neto || 0).toFixed(2)}</td>
                          <td className="p-2 text-right font-mono">${Number(p.precio_1 || 0).toFixed(2)}</td>
                          <td className="p-2 text-right font-mono">{Number(p.stock || 0)}</td>
                          <td className="p-2">{p.proveedores?.[0] || defaultSup || '—'}</td>
                          <td className="p-2 text-right">
                            <button
                              type="button"
                              aria-label="Quitar fila"
                              onClick={() =>
                                setPreview((prev) => prev.filter((_, idx) => idx !== i))
                              }
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
