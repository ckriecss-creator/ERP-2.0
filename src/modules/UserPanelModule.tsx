import React, { useState } from 'react';
import { Calendar, CheckCircle2, Clock, Coffee, Link2, Mail, Play, Search, Trash2, Wallet, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { googleSignIn } from '../lib/googleAuth';
import type { AccountLedgerEntry, AlertItem, BreakStatus, CalendarEvent, PublicUser, UserRole } from '../types/erp';

interface UserPanelModuleProps {
  username: string;
  correo?: string;
  role: UserRole;
  alertas: AlertItem[];
  tareasCal?: CalendarEvent[];
  cuentasEmp: AccountLedgerEntry[];
  breaks: Record<string, BreakStatus>;
  onEmailLinked?: (user: PublicUser) => void;
  notify: (title: string, msg: string) => void;
}

export const UserPanelModule: React.FC<UserPanelModuleProps> = ({
  username,
  correo,
  role,
  alertas,
  tareasCal = [],
  cuentasEmp,
  breaks,
  onEmailLinked,
  notify,
}) => {
  const isAdmin = role === 'admin' || role === 'creador';
  const [filterTab, setFilterTab] = useState<'pendientes' | 'finalizadas'>('pendientes');
  const [search, setSearch] = useState('');
  const [breakReason, setBreakReason] = useState('Salida a Comer');
  const [linkingGmail, setLinkingGmail] = useState(false);
  const [selectedFutureTask, setSelectedFutureTask] = useState<CalendarEvent | null>(null);
  const [postponeDate, setPostponeDate] = useState('');

  const myBreak = breaks[username];

  const myTasks = [...alertas].reverse().filter((a) => {
    const destLower = (a.destinatarios || []).map((d) => d.toLowerCase());
    const isDest = destLower.includes(username.toLowerCase()) || destLower.includes('general');
    if (!isDest) return false;
    if (filterTab === 'pendientes' && a.atendido) return false;
    if (filterTab === 'finalizadas' && !a.atendido) return false;
    if (search.trim() && !a.asunto.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const adminAssigned = [...alertas].reverse().filter(
    (a) => a.emisor === username && !(a.destinatarios || []).includes(username)
  );

  const myLedger = [...cuentasEmp].reverse().filter((c) => c.empleado === username);
  const balance = myLedger.reduce(
    (acc, item) => (item.tipo === 'Cargo' ? acc + item.monto : acc - item.monto),
    0
  );

  const startBreak = async () => {
    try {
      await apiRequest('/api/breaks/start', {
        method: 'POST',
        body: JSON.stringify({ motivo: breakReason }),
      });
      notify('Break Iniciado', 'Tu salida ha sido registrada.');
    } catch (err) {
      notify('Error', (err as Error).message);
    }
  };

  const endBreak = async () => {
    try {
      await apiRequest('/api/breaks/end', { method: 'POST' });
      notify('Regreso Registrado', 'Labores reanudadas.');
    } catch (err) {
      notify('Error', (err as Error).message);
    }
  };

  const handleLinkGmail = async () => {
    setLinkingGmail(true);
    try {
      const { accessToken } = await googleSignIn();
      const res = await apiRequest<{ ok: boolean; user: PublicUser }>('/api/auth/link-my-google', {
        method: 'POST',
        body: JSON.stringify({ googleAccessToken: accessToken }),
      });
      if (onEmailLinked && res.user) onEmailLinked(res.user);
      notify('Gmail Vinculado', `Tu cuenta quedó vinculada a ${res.user?.correo}`);
    } catch (err) {
      notify('Error al vincular', (err as Error).message);
    } finally {
      setLinkingGmail(false);
    }
  };

  const futureTasks = tareasCal
    .filter((ev) => {
      if (ev.completada) return false;
      const assigned = (ev.usuarios_asignados || ['GENERAL']).map((u) => u.toLowerCase());
      return (
        assigned.includes('general') ||
        assigned.includes(username.toLowerCase()) ||
        (ev.creado_por || '').toLowerCase() === username.toLowerCase()
      );
    })
    .sort((a, b) => (a.fecha_hora || '').localeCompare(b.fecha_hora || ''));

  const handleFinishFutureTask = async (ev: CalendarEvent) => {
    try {
      await apiRequest(`/api/calendar/${ev.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ completada: true }),
      });
      setSelectedFutureTask(null);
      notify('Tarea Finalizada', 'La tarea futura quedó completada en el calendario.');
    } catch (err) {
      notify('Error', (err as Error).message);
    }
  };

  const handleAdvanceFutureTask = async (ev: CalendarEvent, targetDateStr: string) => {
    if (!targetDateStr) return;
    const timePart = (ev.fecha_hora || '').slice(11, 16) || '09:00';
    const nextDateTime = targetDateStr.length > 10 ? targetDateStr : `${targetDateStr} ${timePart}`;
    try {
      await apiRequest(`/api/calendar/${ev.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ fecha_hora: nextDateTime }),
      });
      setSelectedFutureTask(null);
      notify('Tarea Pospuesta', `Reprogramada para ${nextDateTime}.`);
    } catch (err) {
      notify('Error', (err as Error).message);
    }
  };

  const handleDeleteFutureTask = async (ev: CalendarEvent) => {
    try {
      await apiRequest(`/api/calendar/${ev.id}`, { method: 'DELETE' });
      setSelectedFutureTask(null);
      notify('Tarea Eliminada', 'Se eliminó del calendario.');
    } catch (err) {
      notify('Error', (err as Error).message);
    }
  };

  const addDaysIso = (baseDateTime: string, days: number) => {
    const match = baseDateTime.match(/(\d{4})-(\d{2})-(\d{2})/);
    const d = match
      ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
      : new Date();
    d.setDate(d.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* LEFT: TASKS & ACCOUNT */}
      <div className="space-y-6 lg:col-span-7">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Archivo Personal de Tareas
            </h2>
            <div className="flex gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => setFilterTab('pendientes')}
                className={`min-h-[34px] rounded-lg px-3 text-xs font-medium ${
                  filterTab === 'pendientes'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-500'
                }`}
              >
                Pendientes
              </button>
              <button
                type="button"
                onClick={() => setFilterTab('finalizadas')}
                className={`min-h-[34px] rounded-lg px-3 text-xs font-medium ${
                  filterTab === 'finalizadas'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-500'
                }`}
              >
                Finalizadas
              </button>
            </div>
          </div>

          <div className="relative mb-3">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar tarea..."
              className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm dark:border-slate-800 dark:bg-slate-950"
            />
          </div>

          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {myTasks.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">Sin tareas en esta categoría.</p>
            ) : (
              myTasks.map((t) => (
                <div
                  key={t.id}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950"
                >
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">
                    {t.asunto}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    {t.atendido ? `Finalizada (${t.hora_fin || ''})` : 'Pendiente'} · {t.fecha_creacion}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
              <Wallet className="h-4 w-4 text-emerald-600" />
              <span>Estado de Cuenta Personal</span>
            </h2>
            <div className="text-right">
              <span className="block text-[11px] text-slate-500">Saldo pendiente</span>
              <span
                className={`font-mono text-2xl font-bold tabular-nums ${
                  balance > 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                ${Math.max(0, balance).toFixed(2)}
              </span>
            </div>
          </div>

          <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
            {myLedger.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">Sin movimientos registrados.</p>
            ) : (
              myLedger.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950"
                >
                  <div>
                    <div className="text-sm font-medium text-slate-900 dark:text-white">{m.concepto}</div>
                    <div className="font-mono text-[11px] text-slate-500 tabular-nums">{m.fecha_hora}</div>
                  </div>
                  <span
                    className={`font-mono text-sm font-bold tabular-nums ${
                      m.tipo === 'Cargo' ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {m.tipo === 'Cargo' ? '+' : '-'}${m.monto.toFixed(2)}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* RIGHT: FUTURE TASKS, BREAK CONTROL & ADMIN MONITOR */}
      <div className="space-y-6 lg:col-span-5">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="mb-3 flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
            <Calendar className="h-4 w-4 text-blue-500" />
            <span>Tareas a Futuro ({futureTasks.length})</span>
          </h2>
          {futureTasks.length === 0 ? (
            <p className="py-5 text-center text-xs text-slate-500">
              No tienes tareas futuras pendientes en el calendario.
            </p>
          ) : (
            <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
              {futureTasks.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => {
                    setSelectedFutureTask(ev);
                    setPostponeDate((ev.fecha_hora || '').slice(0, 10));
                  }}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-left transition-colors hover:border-blue-400 hover:bg-blue-50/40 dark:border-slate-800 dark:bg-slate-950 dark:hover:border-blue-700"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold text-blue-600 tabular-nums dark:text-blue-400">
                      {ev.fecha_hora}
                    </span>
                    <span className="text-[10px] text-slate-500">Ver detalle →</span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs font-semibold text-slate-900 dark:text-white">
                    {ev.descripcion}
                  </p>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="mb-2 flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
            <Mail className="h-4 w-4 text-blue-500" />
            <span>Vinculación con Cuenta de Google</span>
          </h2>
          <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
            {correo
              ? `Cuenta vinculada: ${correo}. Puedes iniciar sesión con Google o con este correo.`
              : 'Conecta tu cuenta de Google para entrar con un clic la próxima vez.'}
          </p>
          <button
            type="button"
            disabled={linkingGmail}
            onClick={() => void handleLinkGmail()}
            className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
          >
            <Link2 className="h-4 w-4" />
            <span>
              {linkingGmail
                ? 'Vinculando con Google...'
                : correo
                ? 'Vincular / Cambiar Cuenta de Google'
                : 'Vincular Cuenta de Google'}
            </span>
          </button>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="mb-3 flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
            <Coffee className="h-4 w-4 text-amber-600" />
            <span>Control de Descanso / Break</span>
          </h2>

          {myBreak ? (
            <div className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-center dark:border-amber-800 dark:bg-amber-950/40">
              <p className="text-sm font-bold text-amber-900 dark:text-amber-300">
                En Break desde las {myBreak.hora_salida}
              </p>
              <p className="text-xs text-amber-800 dark:text-amber-200">Motivo: {myBreak.motivo}</p>
              <button
                type="button"
                onClick={endBreak}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                <Play className="h-4 w-4" />
                <span>Reiniciar Labores</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <label className="block text-xs text-slate-500">Motivo de salida</label>
              <select
                value={breakReason}
                onChange={(e) => setBreakReason(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-800 dark:bg-slate-950"
              >
                <option value="Salida a Comer">Salida a Comer</option>
                <option value="Entrega de Mercancía">Entrega de Mercancía</option>
                <option value="Venta en Ruta Exterior">Venta en Ruta Exterior</option>
                <option value="Asunto Personal">Asunto Personal</option>
              </select>
              <button
                type="button"
                onClick={startBreak}
                className="min-h-[44px] w-full rounded-xl bg-amber-600 text-sm font-semibold text-white hover:bg-amber-700"
              >
                Registrar Salida en Break
              </button>
            </div>
          )}
        </section>

        {isAdmin && (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-3 text-base font-bold text-slate-900 dark:text-white">
              Tareas Asignadas por Mí
            </h2>
            <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
              {adminAssigned.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  No has asignado tareas recientemente.
                </p>
              ) : (
                adminAssigned.map((a) => (
                  <div
                    key={a.id}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950"
                  >
                    <div className="font-semibold text-slate-900 dark:text-white">{a.asunto}</div>
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      Para: {(a.destinatarios || []).join(', ')}
                      {a.fecha_limite ? ` · Vence: ${a.fecha_limite}` : ''}
                    </div>
                    <div className="mt-1 text-slate-500">
                      {a.atendido
                        ? 'Finalizada'
                        : a.aceptado_por
                        ? `En proceso por ${a.aceptado_por}`
                        : 'Pendiente'}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        )}
      </div>

      {selectedFutureTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400">
                <Calendar className="h-5 w-5" />
                <h3 className="font-bold text-slate-900 dark:text-white">Tarea a Futuro</h3>
              </div>
              <button type="button" onClick={() => setSelectedFutureTask(null)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <div className="mb-4 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
              <div className="font-mono text-xs font-bold text-blue-600 tabular-nums dark:text-blue-400">
                {selectedFutureTask.fecha_hora}
              </div>
              <p className="whitespace-pre-wrap text-sm font-medium text-slate-900 dark:text-white">
                {selectedFutureTask.descripcion}
              </p>
              <div className="text-[11px] text-slate-500">
                Creado por: {selectedFutureTask.creado_por} · Para:{' '}
                {(selectedFutureTask.usuarios_asignados || ['GENERAL']).join(', ')}
              </div>
            </div>

            <div className="mb-4 space-y-2 rounded-xl border border-amber-200 bg-amber-50/50 p-3 dark:border-amber-900/50 dark:bg-amber-950/20">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-700 dark:text-amber-300">
                <Clock className="h-3.5 w-3.5" />
                <span>Avanzar / Reprogramar Fecha</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    void handleAdvanceFutureTask(
                      selectedFutureTask,
                      addDaysIso(selectedFutureTask.fecha_hora, 1)
                    )
                  }
                  className="rounded-lg bg-amber-500/20 px-2.5 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-500/30 dark:text-amber-200"
                >
                  +1 día
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleAdvanceFutureTask(
                      selectedFutureTask,
                      addDaysIso(selectedFutureTask.fecha_hora, 7)
                    )
                  }
                  className="rounded-lg bg-amber-500/20 px-2.5 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-500/30 dark:text-amber-200"
                >
                  +1 semana
                </button>
                <input
                  type="date"
                  value={postponeDate}
                  onChange={(e) => setPostponeDate(e.target.value)}
                  className="h-8 flex-1 rounded-lg border border-amber-300 bg-white px-2 text-xs dark:border-amber-800 dark:bg-slate-900"
                />
                <button
                  type="button"
                  onClick={() => void handleAdvanceFutureTask(selectedFutureTask, postponeDate)}
                  className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700"
                >
                  Mover
                </button>
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void handleFinishFutureTask(selectedFutureTask)}
                className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-700"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>Finalizar</span>
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteFutureTask(selectedFutureTask)}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-red-600 px-4 text-xs font-bold text-white hover:bg-red-700"
              >
                <Trash2 className="h-4 w-4" />
                <span>Eliminar</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
