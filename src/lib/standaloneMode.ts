import { saveBootstrapCache } from './offlineSync';
import { DEFAULT_GLOBAL_UI } from './themes';
import type {
  BootstrapData,
  ModulePermissions,
  PublicCompany,
  PublicUser,
  RentActivityMode,
  UserPreferences,
} from '../types/erp';

const STANDALONE_PREFIX = 'standalone:';
const STANDALONE_DATA_KEY = 'cistek_standalone_bootstrap_v1';

export function isStandaloneToken(token: string | null | undefined): boolean {
  return Boolean(token && token.startsWith(STANDALONE_PREFIX));
}

export function makeStandaloneToken(companyId: string): string {
  return `${STANDALONE_PREFIX}${companyId}`;
}

export function loadStandaloneBootstrap(): BootstrapData | null {
  try {
    const raw = localStorage.getItem(STANDALONE_DATA_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as BootstrapData;
  } catch {
    return null;
  }
}

export function saveStandaloneBootstrap(data: BootstrapData): void {
  try {
    localStorage.setItem(STANDALONE_DATA_KEY, JSON.stringify(data));
    if (data.company?.id) {
      saveBootstrapCache(data.company.id, data);
    }
  } catch {
    // ignore storage quota errors
  }
}

export function updateStandalonePrefs(prefs: UserPreferences): UserPreferences {
  const existing = loadStandaloneBootstrap();
  if (existing) {
    const merged: UserPreferences = { ...(existing.me.prefs || {}), ...prefs };
    const next: BootstrapData = {
      ...existing,
      me: { ...existing.me, prefs: merged },
    };
    saveStandaloneBootstrap(next);
    return merged;
  }
  return prefs;
}

export function buildStandaloneBootstrap(options?: {
  companyName?: string;
  userName?: string;
  email?: string;
  activityMode?: RentActivityMode;
}): BootstrapData {
  const existing = loadStandaloneBootstrap();
  const mode: RentActivityMode = options?.activityMode || 'ambas';
  const email = (options?.email || existing?.me?.correo || 'android@local.cistek').trim().toLowerCase();
  const companyId = existing?.company?.id || `local_${Date.now().toString(36)}`;
  const companyName = (options?.companyName || existing?.company?.nombre || 'Mi Negocio (Android)').trim();
  const userName = (options?.userName || existing?.me?.nombre || 'Administrador').trim();

  const hasPos = mode === 'tienda' || mode === 'ambas' || mode === 'personalizada';
  const hasRest = mode === 'restaurante' || mode === 'ambas' || mode === 'personalizada';
  const hasGym = mode === 'gimnasio' || mode === 'personalizada';

  const modulos: ModulePermissions = {
    archivos: true,
    punto_venta: hasPos,
    restaurante: hasRest,
    gimnasio: hasGym,
    contabilidad: true,
    configuracion: true,
    ventas: hasPos,
    inventario_compras: hasPos,
    restaurante_meseros: hasRest,
    restaurante_cocina: hasRest,
    restaurante_caja: hasRest,
    gimnasio_coach: hasGym,
    gimnasio_cliente: false,
  };

  const vencimientoDate = new Date();
  vencimientoDate.setDate(vencimientoDate.getDate() + 30);
  const vencimiento = vencimientoDate.toISOString().slice(0, 10);

  const company: PublicCompany = {
    id: companyId,
    nombre: companyName,
    correo: email,
    vencimiento,
    status: 'activo',
    plan: 'Android Local / Prueba 30 días',
    createdViaGoogle: Boolean(options?.email),
    renta: {
      modo: mode,
      tienda: { activa: hasPos, monto: 0, pagado: true, vencimiento },
      restaurante: { activa: hasRest, monto: 0, pagado: true, vencimiento },
      gimnasio: { activa: hasGym, monto: 0, pagado: true, vencimiento },
    },
    modulos,
  };

  const me: PublicUser = {
    id: existing?.me?.id || 'usr_android_admin',
    nombre: userName,
    nombreCompleto: userName,
    correo: email,
    role: 'admin',
    status: 'activo',
    modulos,
    notas: existing?.me?.notas || [],
    prefs: existing?.me?.prefs || { tema: 'dark', color_theme: 'corporativo' },
  };

  const data: BootstrapData = {
    company,
    me,
    sys: existing?.sys || { default_notif_duration: 10 },
    usuarios: [{ nombre: me.nombre, correo: me.correo, role: me.role, modulos }],
    onlineUsers: [me.nombre],
    breaks: existing?.breaks || {},
    alertas: existing?.alertas || [],
    botones: existing?.botones || [
      { id: 'btn_apoyo', nombre: 'Apoyo en Caja', prioridad: 'Media', color: '#2563eb' },
      { id: 'btn_urgente', nombre: 'Atención Urgente', prioridad: 'Alta', color: '#dc2626' },
      { id: 'btn_cocina', nombre: 'Revisar Pedido', prioridad: 'Media', color: '#d97706' },
    ],
    chatSidebar: existing?.chatSidebar || [],
    noLeidos: existing?.noLeidos || {},
    tareasCal: existing?.tareasCal || [],
    almacen: existing?.almacen || [],
    inventario: existing?.inventario || [],
    ventas: existing?.ventas || [],
    clientes: existing?.clientes || [],
    proveedores: existing?.proveedores || [],
    compras: existing?.compras || [],
    caja: existing?.caja || [],
    cotizaciones: existing?.cotizaciones || [],
    cuentasClientes: existing?.cuentasClientes || [],
    cuentasEmp: existing?.cuentasEmp || [],
    contabilidad: existing?.contabilidad || [],
    auditoria: existing?.auditoria || [
      {
        fecha_hora: new Date().toLocaleString('es-MX'),
        usuario: me.nombre,
        accion: 'Modo Android Local Iniciado',
        detalle: 'Trabajando directamente en este dispositivo sin necesidad de servidor PC.',
      },
    ],
    mesasRestaurante: existing?.mesasRestaurante || [],
    pedidosRestaurante: existing?.pedidosRestaurante || [],
    menuDia: existing?.menuDia || { costo: 0, sopa: '', fuerte: '', bebida: '', postre: '' },
    helpdesk: existing?.helpdesk || [],
    globalUi: existing?.globalUi || DEFAULT_GLOBAL_UI,
  };

  saveStandaloneBootstrap(data);
  return data;
}
