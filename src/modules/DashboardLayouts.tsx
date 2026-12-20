import React from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  CalendarClock,
  CheckCircle2,
  Cloud,
  Crown,
  Dumbbell,
  FolderArchive,
  LayoutGrid,
  ListTodo,
  Paperclip,
  Pin,
  Plus,
  ShoppingCart,
  Store,
  Users,
  Utensils,
} from 'lucide-react';
import { DEFAULT_ALERT_SOUND_ID } from '../lib/soundCatalog';
import type {
  AlertItem,
  CalendarEvent,
  CustomAlertButton,
  DashboardLayoutId,
  ModuleKey,
  PostItNote,
  UserPreferences,
  UserRole,
} from '../types/erp';

export interface AltDashboardProps {
  layout: Exclude<DashboardLayoutId, 'clasico'>;
  username: string;
  role: UserRole;
  isAdmin: boolean;
  users: Array<{ nombre: string; correo: string; role: UserRole }>;
  onlineUsers: string[];
  alertas: AlertItem[];
  visibleAlerts: AlertItem[];
  botones: CustomAlertButton[];
  notas: PostItNote[];
  tareasCal: CalendarEvent[];
  prefs: UserPreferences;
  timeStr: string;
  ampm: string;
  dateStr: string;
  weatherTemp: string;
  quickDest: string[];
  recipientOptions: string[];
  filterMode: 'todas' | 'pendientes' | 'finalizadas';
  setFilterMode: (m: 'todas' | 'pendientes' | 'finalizadas') => void;
  toggleRecipient: (list: string[], setList: (v: string[]) => void, value: string) => void;
  setQuickDest: (v: string[]) => void;
  sendAlert: (payload: {
    asunto: string;
    prioridad: 'Baja' | 'Media' | 'Alta';
    destinatarios: string[];
    sonido?: string;
  }) => Promise<void>;
  ownTitle: string;
  setOwnTitle: (v: string) => void;
  ownDesc: string;
  setOwnDesc: (v: string) => void;
  ownPri: 'Baja' | 'Media' | 'Alta';
  setOwnPri: (v: 'Baja' | 'Media' | 'Alta') => void;
  handleOwnTask: (e: React.FormEvent) => Promise<void>;
  adminDest: string[];
  setAdminDest: (v: string[]) => void;
  adminDesc: string;
  setAdminDesc: (v: string) => void;
  adminPri: 'Baja' | 'Media' | 'Alta';
  setAdminPri: (v: 'Baja' | 'Media' | 'Alta') => void;
  adminFile: File | null;
  setAdminFile: (f: File | null) => void;
  handleAdminTask: (e: React.FormEvent) => Promise<void>;
  noteTitle: string;
  setNoteTitle: (v: string) => void;
  noteBody: string;
  setNoteBody: (v: string) => void;
  handleAddNote: (e: React.FormEvent) => Promise<void>;
  openNewBtnModal: () => void;
  onSelectModule?: (m: ModuleKey) => void;
  renderAlertCard: (al: AlertItem) => React.ReactNode;
  renderPostItCard: (n: PostItNote) => React.ReactNode;
}

const SHORTCUTS: Array<{ key: ModuleKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'punto_venta', label: 'Punto de Venta', icon: ShoppingCart },
  { key: 'restaurante', label: 'Restaurante', icon: Utensils },
  { key: 'gimnasio', label: 'Gimnasio', icon: Dumbbell },
  { key: 'calendario', label: 'Calendario', icon: CalendarClock },
  { key: 'archivos', label: 'Archivos', icon: FolderArchive },
  { key: 'contabilidad', label: 'Contabilidad', icon: Store },
];

export const DashboardLayouts: React.FC<AltDashboardProps> = (p) => {
  const totalAlerts = p.alertas.length;
  const pendingAlerts = p.alertas.filter((a) => !a.atendido);
  const doneAlerts = p.alertas.filter((a) => a.atendido);
  const highAlerts = pendingAlerts.filter((a) => a.prioridad === 'Alta');
  const medAlerts = pendingAlerts.filter((a) => a.prioridad === 'Media');
  const lowAlerts = pendingAlerts.filter((a) => a.prioridad === 'Baja');
  const completionPct = totalAlerts > 0 ? Math.round((doneAlerts.length / totalAlerts) * 100) : 100;

  const upcomingEvents = [...p.tareasCal]
    .sort((a, b) => a.fecha_hora.localeCompare(b.fecha_hora))
    .slice(0, 5);

  const filterBar = (
    <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-950">
      {(['todas', 'pendientes', 'finalizadas'] as const).map((mode) => (
        <button
          key={mode}
          type="button"
          onClick={() => p.setFilterMode(mode)}
          className={`min-h-[30px] rounded-md px-2.5 text-[11px] font-semibold transition-colors ${
            p.filterMode === mode
              ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
              : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
          }`}
        >
          {mode === 'todas' ? 'Todo' : mode === 'pendientes' ? 'Activos' : 'Listos'}
        </button>
      ))}
    </div>
  );

  const quickButtonsGrid = (large = false) => (
    <div className={`grid gap-2 ${large ? 'grid-cols-2 xl:grid-cols-3' : 'grid-cols-2'}`}>
      {p.botones.length === 0 ? (
        <p className="col-span-full text-xs text-slate-500">Sin botones rápidos configurados.</p>
      ) : (
        p.botones.map((b) => (
          <button
            key={b.id}
            type="button"
            style={{ backgroundColor: b.color || '#2563eb' }}
            onClick={() =>
              void p.sendAlert({
                asunto: b.nombre,
                prioridad: b.prioridad,
                destinatarios: p.quickDest,
                sonido: b.sonido || p.prefs.alert_sound || DEFAULT_ALERT_SOUND_ID,
              })
            }
            className={`flex items-center justify-center rounded-xl px-3 text-center font-bold text-white shadow-xs transition-transform hover:opacity-95 active:scale-[0.98] ${
              large ? 'min-h-[76px] text-sm' : 'min-h-[44px] text-xs'
            }`}
          >
            {b.nombre}
          </button>
        ))
      )}
    </div>
  );

  const recipientChips = (
    <div className="flex flex-wrap gap-1.5">
      {p.recipientOptions.map((opt) => {
        const selected = p.quickDest.includes(opt);
        return (
          <button
            key={opt}
            type="button"
            onClick={() => p.toggleRecipient(p.quickDest, p.setQuickDest, opt)}
            className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
              selected
                ? 'bg-blue-600 text-white'
                : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
            }`}
          >
            {opt === 'GENERAL' ? 'Todos' : opt}
          </button>
        );
      })}
    </div>
  );

  const onlineTeamStrip = (
    <div className="flex flex-wrap gap-1.5">
      {p.users.map((u) => {
        const online = p.onlineUsers.includes(u.nombre);
        return (
          <div
            key={u.nombre}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
              online
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-950'
            }`}
          >
            <span className={`h-2 w-2 rounded-full ${online ? 'bg-emerald-500' : 'bg-slate-400'}`} />
            <span>{u.nombre}</span>
          </div>
        );
      })}
    </div>
  );

  const ownTaskCard = (radiusClass = 'rounded-2xl') => (
    <form
      onSubmit={p.handleOwnTask}
      className={`space-y-2.5 border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 ${radiusClass}`}
    >
      <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
        <CheckCircle2 className="h-4 w-4" />
        <span>Tarea Propia</span>
      </h3>
      <input
        type="text"
        required
        value={p.ownTitle}
        onChange={(e) => p.setOwnTitle(e.target.value)}
        placeholder="Título de la tarea..."
        className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs dark:border-slate-700 dark:bg-slate-950"
      />
      <textarea
        rows={2}
        value={p.ownDesc}
        onChange={(e) => p.setOwnDesc(e.target.value)}
        placeholder="Descripción o detalles (opcional)..."
        className="w-full resize-none rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
      />
      <div className="flex gap-2">
        <select
          value={p.ownPri}
          onChange={(e) => p.setOwnPri(e.target.value as 'Baja' | 'Media' | 'Alta')}
          className="min-h-[38px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
        >
          <option value="Alta">Alta</option>
          <option value="Media">Media</option>
          <option value="Baja">Baja</option>
        </select>
        <button
          type="submit"
          className="min-h-[38px] flex-1 rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700"
        >
          Registrar Tarea
        </button>
      </div>
    </form>
  );

  const createNoteCard = (radiusClass = 'rounded-2xl') => (
    <form
      onSubmit={p.handleAddNote}
      className={`space-y-2.5 border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 ${radiusClass}`}
    >
      <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-500">
        <Pin className="h-4 w-4" />
        <span>Crear Post-it</span>
      </h3>
      <input
        type="text"
        required
        value={p.noteTitle}
        onChange={(e) => p.setNoteTitle(e.target.value)}
        placeholder="Título del post-it..."
        className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs dark:border-slate-700 dark:bg-slate-950"
      />
      <textarea
        rows={2}
        required
        value={p.noteBody}
        onChange={(e) => p.setNoteBody(e.target.value)}
        placeholder="Contenido de la nota..."
        className="w-full resize-none rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
      />
      <button
        type="submit"
        className="min-h-[38px] w-full rounded-lg bg-amber-500 px-3 text-xs font-bold text-slate-950 hover:bg-amber-400"
      >
        Fijar Post-it
      </button>
    </form>
  );

  const assignTaskCard = (radiusClass = 'rounded-2xl') => (
    <form
      onSubmit={p.handleAdminTask}
      className={`space-y-2.5 border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 ${radiusClass}`}
    >
      <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-red-500">
        <Crown className="h-4 w-4" />
        <span>Asignar Tarea a Personal</span>
      </h3>
      <div className="flex max-h-20 flex-wrap gap-1 overflow-y-auto rounded-lg bg-slate-50 p-1.5 dark:bg-slate-950">
        {p.recipientOptions.map((opt) => {
          const selected = p.adminDest.includes(opt);
          return (
            <button
              key={opt}
              type="button"
              onClick={() => p.toggleRecipient(p.adminDest, p.setAdminDest, opt)}
              className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                selected
                  ? 'bg-red-600 text-white'
                  : 'bg-slate-200/70 text-slate-600 hover:bg-slate-300/70 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {opt === 'GENERAL' ? 'TODOS' : opt}
            </button>
          );
        })}
      </div>
      <input
        type="text"
        required
        value={p.adminDesc}
        onChange={(e) => p.setAdminDesc(e.target.value)}
        placeholder="Instrucción o tarea a asignar..."
        className="min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs dark:border-slate-700 dark:bg-slate-950"
      />
      <div className="flex items-center gap-2">
        <select
          value={p.adminPri}
          onChange={(e) => p.setAdminPri(e.target.value as 'Baja' | 'Media' | 'Alta')}
          className="min-h-[38px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
        >
          <option value="Alta">Alta</option>
          <option value="Media">Media</option>
          <option value="Baja">Baja</option>
        </select>
        <label className="flex min-h-[38px] min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[11px] text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300">
          <Paperclip className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{p.adminFile ? p.adminFile.name : 'Adjunto'}</span>
          <input
            type="file"
            className="hidden"
            onChange={(e) => p.setAdminFile(e.target.files?.[0] || null)}
          />
        </label>
        <button
          type="submit"
          className="min-h-[38px] shrink-0 rounded-lg bg-red-600 px-3 text-xs font-bold text-white hover:bg-red-700"
        >
          Asignar
        </button>
      </div>
    </form>
  );

  const postItWallCard = (radiusClass = 'rounded-2xl', maxHClass = 'max-h-[280px]') => (
    <div
      className={`border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 ${radiusClass}`}
    >
      <h3 className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-500">
        <Pin className="h-4 w-4" />
        <span>Muro de Post-its ({p.notas.length})</span>
      </h3>
      <div className={`${maxHClass} space-y-2.5 overflow-y-auto pr-1`}>
        {p.notas.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-500">No tienes notas aún.</p>
        ) : (
          [...p.notas].reverse().map(p.renderPostItCard)
        )}
      </div>
    </div>
  );

  // 2. EJECUTIVO
  if (p.layout === 'ejecutivo') {
    return (
      <div className="hidden space-y-5 lg:block">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
              Vista Ejecutiva · {p.dateStr}
            </p>
            <h1 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
              Hola, {p.username}
            </h1>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Control simplificado de tu empresa en un solo vistazo
            </p>
          </div>
          <div className="text-right">
            <div className="font-mono text-4xl font-bold tracking-tight text-slate-900 tabular-nums dark:text-white">
              {p.timeStr} <span className="text-lg text-slate-500">{p.ampm}</span>
            </div>
            <div className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400">
              <Cloud className="h-4 w-4" />
              <span>{p.weatherTemp}</span>
            </div>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-4 gap-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs font-semibold text-slate-500">Pendientes</div>
            <div className="mt-2 font-mono text-3xl font-bold text-amber-600 tabular-nums">
              {pendingAlerts.length}
            </div>
            <div className="mt-1 text-[11px] text-slate-400">{highAlerts.length} de prioridad alta</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs font-semibold text-slate-500">Avance Hoy</div>
            <div className="mt-2 font-mono text-3xl font-bold text-emerald-600 tabular-nums">
              {completionPct}%
            </div>
            <div className="mt-1 text-[11px] text-slate-400">{doneAlerts.length} completadas</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs font-semibold text-slate-500">Equipo en Línea</div>
            <div className="mt-2 font-mono text-3xl font-bold text-blue-600 tabular-nums">
              {p.onlineUsers.length} / {p.users.length}
            </div>
            <div className="mt-1 text-[11px] text-slate-400">Personal conectado ahora</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs font-semibold text-slate-500">Notas & Agenda</div>
            <div className="mt-2 font-mono text-3xl font-bold text-purple-600 tabular-nums">
              {p.notas.length} / {p.tareasCal.length}
            </div>
            <div className="mt-1 text-[11px] text-slate-400">Post-its / Eventos</div>
          </div>
        </div>

        {/* 1-Click Module Shortcuts */}
        {p.onSelectModule && (
          <div className="grid grid-cols-6 gap-3">
            {SHORTCUTS.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                type="button"
                onClick={() => p.onSelectModule?.(key)}
                className="flex flex-col items-center gap-2 rounded-2xl border border-slate-200 bg-white p-4 text-xs font-semibold text-slate-700 transition-all hover:-translate-y-0.5 hover:border-blue-500 hover:text-blue-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
              >
                <Icon className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-12 gap-5">
          <section className="col-span-8 flex flex-col rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-bold">
                <ListTodo className="h-4 w-4 text-blue-600" />
                <span>Actividades y Alertas Prioritarias</span>
              </h2>
              {filterBar}
            </div>
            <div className="max-h-[380px] space-y-2.5 overflow-y-auto pr-1">
              {p.visibleAlerts.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500">Sin pendientes en esta vista.</p>
              ) : (
                p.visibleAlerts.map(p.renderAlertCard)
              )}
            </div>
          </section>
          <section className="col-span-4 flex flex-col gap-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-bold">Alertas Rápidas</h3>
                {p.isAdmin && (
                  <button
                    type="button"
                    onClick={p.openNewBtnModal}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-semibold dark:bg-slate-800"
                  >
                    <Plus className="h-3 w-3" /> Botón
                  </button>
                )}
              </div>
              <div className="mb-3">{recipientChips}</div>
              {quickButtonsGrid(false)}
            </div>
            <div className="flex-1 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-amber-500">
                <Pin className="h-4 w-4" /> Notas Rápidas
              </h3>
              <div className="max-h-[210px] space-y-2.5 overflow-y-auto pr-1">
                {p.notas.length === 0 ? (
                  <p className="text-xs text-slate-500">No tienes notas aún.</p>
                ) : (
                  [...p.notas].reverse().map(p.renderPostItCard)
                )}
              </div>
            </div>
          </section>
        </div>

        <div className="grid grid-cols-3 gap-4">
          {ownTaskCard('rounded-2xl')}
          {assignTaskCard('rounded-2xl')}
          {createNoteCard('rounded-2xl')}
        </div>
      </div>
    );
  }

  // 3. COMANDO (Real-time live command center)
  if (p.layout === 'comando') {
    return (
      <div className="hidden space-y-4 lg:block">
        <div className="flex items-center justify-between rounded-2xl border border-slate-800 bg-slate-900 px-6 py-4 text-white shadow-md">
          <div className="flex items-center gap-4">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-600">
              <Activity className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold tracking-wide uppercase">Centro de Comando</span>
                <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" /> EN VIVO
                </span>
              </div>
              <p className="text-xs text-slate-400">
                {p.dateStr} · {highAlerts.length} urgentes · {p.onlineUsers.length} conectado(s)
              </p>
            </div>
          </div>
          <div className="flex items-center gap-5">
            <span className="text-sm font-semibold text-blue-300">{p.weatherTemp}</span>
            <span className="font-mono text-3xl font-bold tabular-nums">
              {p.timeStr} <span className="text-base text-slate-400">{p.ampm}</span>
            </span>
          </div>
        </div>

        <div className="grid grid-cols-12 gap-4">
          <section className="col-span-4 space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                <Users className="h-4 w-4" /> Personal Conectado
              </h3>
              {onlineTeamStrip}
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Disparo de Alertas
                </h3>
                {p.isAdmin && (
                  <button
                    type="button"
                    onClick={p.openNewBtnModal}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <Plus className="h-3 w-3" /> Botón
                  </button>
                )}
              </div>
              <div className="mb-3">{recipientChips}</div>
              {quickButtonsGrid(false)}
            </div>
            {ownTaskCard('rounded-2xl')}
            {assignTaskCard('rounded-2xl')}
          </section>

          <section className="col-span-5 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Cola Operativa ({p.visibleAlerts.length})
              </h3>
              {filterBar}
            </div>
            <div className="max-h-[520px] space-y-2.5 overflow-y-auto pr-1">
              {p.visibleAlerts.length === 0 ? (
                <p className="py-12 text-center text-xs text-slate-500">Todo bajo control.</p>
              ) : (
                p.visibleAlerts.map(p.renderAlertCard)
              )}
            </div>
          </section>

          <section className="col-span-3 space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-purple-600">
                <CalendarClock className="h-4 w-4" /> Agenda Próxima
              </h3>
              {upcomingEvents.length === 0 ? (
                <p className="text-xs text-slate-500">Sin eventos próximos.</p>
              ) : (
                <div className="space-y-2">
                  {upcomingEvents.map((ev) => (
                    <div
                      key={ev.id}
                      className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs dark:border-slate-800 dark:bg-slate-950"
                    >
                      <div className="font-mono text-[10px] text-purple-600 dark:text-purple-400">
                        {ev.fecha_hora.replace('T', ' ')}
                      </div>
                      <div className="font-semibold text-slate-800 dark:text-slate-100">
                        {ev.descripcion}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            {createNoteCard('rounded-2xl')}
            {postItWallCard('rounded-2xl', 'max-h-[260px]')}
          </section>
        </div>
      </div>
    );
  }

  // 4. OPERATIVO (XL touch buttons for POS / kitchen / fast floor)
  if (p.layout === 'operativo') {
    return (
      <div className="hidden space-y-5 lg:block">
        <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-6 py-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-4">
            <Bell className="h-7 w-7 text-blue-600" />
            <div>
              <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                Panel de Operación Rápida
              </h1>
              <p className="text-xs text-slate-500">Un toque para alertar a tu equipo</p>
            </div>
          </div>
          <div className="flex items-center gap-4">
            <span className="rounded-xl bg-amber-500/15 px-3 py-1.5 font-mono text-sm font-bold text-amber-700 dark:text-amber-300">
              {pendingAlerts.length} pendientes
            </span>
            <div className="font-mono text-3xl font-bold tabular-nums text-slate-900 dark:text-white">
              {p.timeStr} <span className="text-base text-slate-500">{p.ampm}</span>
            </div>
          </div>
        </div>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-sm font-bold">Selecciona destinatarios y presiona un botón</h2>
              {recipientChips}
            </div>
            {p.isAdmin && (
              <button
                type="button"
                onClick={p.openNewBtnModal}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs font-bold text-white"
              >
                <Plus className="h-4 w-4" /> Nuevo Botón
              </button>
            )}
          </div>
          {quickButtonsGrid(true)}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-bold">Atención Inmediata</h2>
            {filterBar}
          </div>
          <div className="grid max-h-[380px] grid-cols-2 gap-3 overflow-y-auto pr-1">
            {p.visibleAlerts.length === 0 ? (
              <p className="col-span-2 py-10 text-center text-xs text-slate-500">
                No hay alertas activas en este momento.
              </p>
            ) : (
              p.visibleAlerts.map(p.renderAlertCard)
            )}
          </div>
        </section>

        <div className="grid grid-cols-12 gap-4">
          <div className="col-span-4">{ownTaskCard('rounded-2xl')}</div>
          <div className="col-span-4">{assignTaskCard('rounded-2xl')}</div>
          <div className="col-span-4">{createNoteCard('rounded-2xl')}</div>
        </div>

        {postItWallCard('rounded-2xl', 'max-h-[260px]')}
      </div>
    );
  }

  // 5. ANALITICO (Bars, priority breakdown, progress, agenda)
  if (p.layout === 'analitico') {
    const pctHigh = pendingAlerts.length ? Math.round((highAlerts.length / pendingAlerts.length) * 100) : 0;
    const pctMed = pendingAlerts.length ? Math.round((medAlerts.length / pendingAlerts.length) * 100) : 0;
    const pctLow = pendingAlerts.length ? Math.round((lowAlerts.length / pendingAlerts.length) * 100) : 0;

    return (
      <div className="hidden space-y-5 lg:block">
        <div className="grid grid-cols-12 gap-4">
          <div className="col-span-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-blue-600">
              <BarChart3 className="h-4 w-4" /> Cumplimiento General
            </div>
            <div className="mt-3 flex items-baseline justify-between">
              <span className="font-mono text-4xl font-bold tabular-nums">{completionPct}%</span>
              <span className="text-xs text-slate-500">
                {doneAlerts.length} de {totalAlerts} tareas
              </span>
            </div>
            <div className="mt-3 h-3 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{ width: `${completionPct}%` }}
              />
            </div>
          </div>

          <div className="col-span-5 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">
              Distribución de Pendientes por Prioridad
            </div>
            <div className="space-y-2.5 text-xs">
              <div>
                <div className="mb-1 flex justify-between font-semibold">
                  <span className="text-red-600">Alta</span>
                  <span className="font-mono">{highAlerts.length} ({pctHigh}%)</span>
                </div>
                <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800">
                  <div className="h-full rounded-full bg-red-500" style={{ width: `${pctHigh}%` }} />
                </div>
              </div>
              <div>
                <div className="mb-1 flex justify-between font-semibold">
                  <span className="text-amber-600">Media</span>
                  <span className="font-mono">{medAlerts.length} ({pctMed}%)</span>
                </div>
                <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800">
                  <div className="h-full rounded-full bg-amber-500" style={{ width: `${pctMed}%` }} />
                </div>
              </div>
              <div>
                <div className="mb-1 flex justify-between font-semibold">
                  <span className="text-emerald-600">Baja</span>
                  <span className="font-mono">{lowAlerts.length} ({pctLow}%)</span>
                </div>
                <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800">
                  <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pctLow}%` }} />
                </div>
              </div>
            </div>
          </div>

          <div className="col-span-3 flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">{p.dateStr}</div>
            <div className="font-mono text-3xl font-bold tabular-nums">
              {p.timeStr} <span className="text-sm text-slate-500">{p.ampm}</span>
            </div>
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="inline-flex items-center gap-1 text-blue-600">
                <Cloud className="h-3.5 w-3.5" /> {p.weatherTemp}
              </span>
              <span className="inline-flex items-center gap-1 text-emerald-600">
                <CheckCircle2 className="h-3.5 w-3.5" /> {p.onlineUsers.length} activos
              </span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-12 gap-4">
          <section className="col-span-7 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-bold">Bitácora de Alertas y Seguimiento</h2>
              {filterBar}
            </div>
            <div className="max-h-[420px] space-y-2.5 overflow-y-auto pr-1">
              {p.visibleAlerts.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500">Sin registros en esta vista.</p>
              ) : (
                p.visibleAlerts.map(p.renderAlertCard)
              )}
            </div>
          </section>
          <section className="col-span-5 space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                  <Bell className="h-4 w-4" /> Botones de Alerta Rápida
                </h3>
                {p.isAdmin && (
                  <button
                    type="button"
                    onClick={p.openNewBtnModal}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <Plus className="h-3 w-3" /> Botón
                  </button>
                )}
              </div>
              <div className="mb-3">{recipientChips}</div>
              {quickButtonsGrid(false)}
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-purple-600">
                Próximos Eventos ({p.tareasCal.length})
              </h3>
              <div className="space-y-2">
                {upcomingEvents.length === 0 ? (
                  <p className="text-xs text-slate-500">Sin eventos programados.</p>
                ) : (
                  upcomingEvents.map((ev) => (
                    <div key={ev.id} className="rounded-lg bg-slate-50 p-2 text-xs dark:bg-slate-950">
                      <span className="font-mono text-[10px] text-purple-500">
                        {ev.fecha_hora.replace('T', ' ')}
                      </span>
                      <div className="font-semibold">{ev.descripcion}</div>
                    </div>
                  ))
                )}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-blue-600">Equipo</h3>
              {onlineTeamStrip}
            </div>
          </section>
        </div>

        <div className="grid grid-cols-12 gap-4">
          <div className="col-span-3">{ownTaskCard('rounded-2xl')}</div>
          <div className="col-span-3">{assignTaskCard('rounded-2xl')}</div>
          <div className="col-span-3">{createNoteCard('rounded-2xl')}</div>
          <div className="col-span-3">{postItWallCard('rounded-2xl', 'max-h-[240px]')}</div>
        </div>
      </div>
    );
  }

  // 6. COMPACTO (Single-screen clean dense dashboard)
  if (p.layout === 'compacto') {
    return (
      <div className="hidden space-y-3 lg:block">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-3 text-xs font-bold">
            <span className="font-mono text-lg tabular-nums">
              {p.timeStr} {p.ampm}
            </span>
            <span className="text-slate-400">|</span>
            <span>{p.dateStr}</span>
            <span className="text-blue-600">{p.weatherTemp}</span>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="rounded bg-amber-500/15 px-2 py-0.5 font-bold text-amber-700 dark:text-amber-300">
              {pendingAlerts.length} pendientes
            </span>
            <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-bold text-emerald-700 dark:text-emerald-300">
              {p.onlineUsers.length} en línea
            </span>
            {filterBar}
          </div>
        </div>

        {/* Inline fast creators */}
        <div className="grid grid-cols-12 gap-3">
          <form
            onSubmit={p.handleOwnTask}
            className="col-span-4 flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900"
          >
            <input
              type="text"
              required
              value={p.ownTitle}
              onChange={(e) => p.setOwnTitle(e.target.value)}
              placeholder="+ Título tarea..."
              className="h-8 w-32 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              type="text"
              value={p.ownDesc}
              onChange={(e) => p.setOwnDesc(e.target.value)}
              placeholder="Descripción..."
              className="h-8 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
            <select
              value={p.ownPri}
              onChange={(e) => p.setOwnPri(e.target.value as 'Baja' | 'Media' | 'Alta')}
              className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="Media">Media</option>
              <option value="Alta">Alta</option>
              <option value="Baja">Baja</option>
            </select>
            <button
              type="submit"
              className="h-8 rounded-lg bg-emerald-600 px-2.5 text-xs font-bold text-white"
            >
              Añadir
            </button>
          </form>

          <form
            onSubmit={p.handleAddNote}
            className="col-span-4 flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900"
          >
            <input
              type="text"
              required
              value={p.noteTitle}
              onChange={(e) => p.setNoteTitle(e.target.value)}
              placeholder="+ Título post-it"
              className="h-8 w-28 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              type="text"
              required
              value={p.noteBody}
              onChange={(e) => p.setNoteBody(e.target.value)}
              placeholder="Texto de la nota..."
              className="h-8 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
            <button
              type="submit"
              className="h-8 rounded-lg bg-amber-500 px-2.5 text-xs font-bold text-slate-950"
            >
              Fijar
            </button>
          </form>

          <div className="col-span-4">{assignTaskCard('rounded-xl')}</div>
        </div>

        <div className="grid grid-cols-12 gap-3">
          <section className="col-span-8 rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
            <div className="max-h-[calc(100vh-14rem)] space-y-2 overflow-y-auto pr-1">
              {p.visibleAlerts.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500">Sin registros en esta vista.</p>
              ) : (
                p.visibleAlerts.map(p.renderAlertCard)
              )}
            </div>
          </section>
          <section className="col-span-4 space-y-3">
            <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-xs font-bold text-blue-600 dark:text-blue-400">
                  <Bell className="h-3.5 w-3.5" /> Alertas Rápidas
                </h3>
                {p.isAdmin && (
                  <button
                    type="button"
                    onClick={p.openNewBtnModal}
                    className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <Plus className="h-3 w-3" /> Botón
                  </button>
                )}
              </div>
              <div className="mb-2">{recipientChips}</div>
              {quickButtonsGrid(false)}
            </div>
            <div className="max-h-[340px] space-y-2 overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
              {p.notas.length === 0 ? (
                <p className="text-xs text-slate-500">Sin post-its.</p>
              ) : (
                [...p.notas].reverse().map(p.renderPostItCard)
              )}
            </div>
          </section>
        </div>
      </div>
    );
  }

  // 7. TARJETAS (Modern Bento Grid)
  return (
    <div className="hidden grid-cols-12 gap-4 lg:grid">
      {/* Clock Hero Card */}
      <div className="cistek-hero-gradient col-span-5 flex flex-col justify-between rounded-3xl p-6 text-white shadow-lg">
        <div className="flex items-center justify-between text-xs font-semibold text-white/80">
          <span className="inline-flex items-center gap-1.5">
            <LayoutGrid className="h-4 w-4" /> Vista Bento · {p.username}
          </span>
          <span className="inline-flex items-center gap-1">
            <Cloud className="h-4 w-4" /> {p.weatherTemp}
          </span>
        </div>
        <div className="my-4">
          <div className="font-mono text-5xl font-bold tracking-tight tabular-nums">
            {p.timeStr} <span className="text-xl text-white/80">{p.ampm}</span>
          </div>
          <p className="mt-1 text-sm text-white/90">{p.dateStr}</p>
        </div>
        <div className="flex gap-3 text-xs font-bold">
          <span className="rounded-xl bg-white/15 px-3 py-1.5">{pendingAlerts.length} pendientes</span>
          <span className="rounded-xl bg-white/15 px-3 py-1.5">{completionPct}% completado</span>
        </div>
      </div>

      {/* Quick Alerts Bento */}
      <div className="col-span-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-bold">Alertas Instantáneas</h3>
          {p.isAdmin && (
            <button
              type="button"
              onClick={p.openNewBtnModal}
              className="rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-bold dark:bg-slate-800"
            >
              + Botón
            </button>
          )}
        </div>
        <div className="mb-3">{recipientChips}</div>
        {quickButtonsGrid(false)}
      </div>

      {/* Team & Agenda Bento */}
      <div className="col-span-3 flex flex-col justify-between gap-3 rounded-3xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">Equipo Online</h3>
          {onlineTeamStrip}
        </div>
        {p.onSelectModule && (
          <div className="grid grid-cols-2 gap-1.5">
            {SHORTCUTS.slice(0, 4).map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                type="button"
                onClick={() => p.onSelectModule?.(key)}
                className="flex items-center gap-1.5 rounded-xl bg-slate-100 px-2.5 py-2 text-[11px] font-bold text-slate-700 hover:bg-blue-600 hover:text-white dark:bg-slate-800 dark:text-slate-200"
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{label}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Operational Feed Bento */}
      <div className="col-span-7 rounded-3xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-bold">Historial & Tareas</h3>
          {filterBar}
        </div>
        <div className="max-h-[340px] space-y-2.5 overflow-y-auto pr-1">
          {p.visibleAlerts.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500">Sin actividades en esta vista.</p>
          ) : (
            p.visibleAlerts.map(p.renderAlertCard)
          )}
        </div>
      </div>

      {/* Post-its Bento */}
      <div className="col-span-5 rounded-3xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-amber-500">
          <Pin className="h-4 w-4" /> Muro de Post-its
        </h3>
        <div className="max-h-[340px] space-y-2.5 overflow-y-auto pr-1">
          {p.notas.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500">Sin notas adheridas.</p>
          ) : (
            [...p.notas].reverse().map(p.renderPostItCard)
          )}
        </div>
      </div>

      {/* Creators Bento Row (always present in every dashboard) */}
      <div className="col-span-4">{ownTaskCard('rounded-3xl shadow-xs')}</div>
      <div className="col-span-4">{assignTaskCard('rounded-3xl shadow-xs')}</div>
      <div className="col-span-4">{createNoteCard('rounded-3xl shadow-xs')}</div>
    </div>
  );
};
