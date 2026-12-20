import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Dumbbell,
  FolderOpen,
  LayoutDashboard,
  Settings,
  ShoppingCart,
  Sparkles,
  UserCircle,
  Utensils,
  X,
} from 'lucide-react';
import type { ModuleKey } from '../types/erp';

export interface TutorialSectionDef {
  id: string;
  moduleKey: ModuleKey;
  title: string;
  description: string;
  tips: string[];
  icon: React.FC<{ className?: string }>;
}

export const TUTORIAL_SECTIONS: TutorialSectionDef[] = [
  {
    id: 'inicio',
    moduleKey: 'inicio',
    title: 'Dashboard Operativo y Tareas',
    description:
      'Desde tu pantalla principal controlas el reloj, alertas al equipo, tus tareas propias (con título y descripción), asignación de tareas, Post-its editables y el visor de espacio de almacenamiento.',
    tips: [
      'Haz clic en el visor de espacio para ver cuánto ocupa cada apartado y liberar archivos antiguos por fecha.',
      'Puedes marcar Post-its como realizados y editarlos en cualquier momento.',
      'Todos los paneles (Alertas, Tareas Propias, Asignación y Post-its) permanecen siempre visibles.',
    ],
    icon: LayoutDashboard,
  },
  {
    id: 'punto_venta',
    moduleKey: 'punto_venta',
    title: 'Punto de Venta (POS) y Precios',
    description:
      'En cada partida del carrito puedes elegir Precio 1, Precio 2 o Precio 3, modificar manualmente el precio unitario o aplicar un porcentaje de descuento o aumento. Además puedes agregar un comentario para imprimirse en el ticket.',
    tips: [
      'La búsqueda muestra primero coincidencias por Código y después por Descripción.',
      'Usa los filtros de Proveedor y Faltantes (stock en 0) para preparar compras rápidamente.',
    ],
    icon: ShoppingCart,
  },
  {
    id: 'productos_ia',
    moduleKey: 'punto_venta',
    title: 'Asistente IA y Gráficas de Producto',
    description:
      'Consulta compatibilidad e información para clientes desde el Chat IA, autocompleta compatibilidad/medidas de un producto desde internet e importa listas de productos desde cualquier sistema (CSV, Excel texto, PDF o foto).',
    tips: [
      'Haz clic sobre el nombre o el ícono de gráfica de un producto para ver historial de compra y ventas (semanal, mensual o anual).',
      'Asigna múltiples proveedores a cada producto para rastrear entradas en el historial de movimientos.',
    ],
    icon: Sparkles,
  },
  {
    id: 'archivos',
    moduleKey: 'archivos',
    title: 'Almacén de Archivos y Carpetas Privadas',
    description:
      'Sube documentos compartidos o crea carpetas privadas que solo tú podrás visualizar y administrar.',
    tips: [
      'Marca la casilla "Carpeta privada (solo yo)" al crear una carpeta personal.',
      'Asigna fecha de expiración automática si subes archivos temporales.',
    ],
    icon: FolderOpen,
  },
  {
    id: 'calendario',
    moduleKey: 'calendario',
    title: 'Calendario y Recordatorios',
    description:
      'Programa citas, cobros o recordatorios con alerta sonora y notificación visual para ti o para todo el equipo.',
    tips: [
      'Las tareas a futuro también aparecen en "Mi Panel Usuario" para finalizarlas, posponerlas o eliminarlas rápidamente.',
    ],
    icon: Calendar,
  },
  {
    id: 'usuario',
    moduleKey: 'usuario',
    title: 'Mi Panel Usuario y Break / Salida',
    description:
      'Revisa tu estado de cuenta personal, vincula tu cuenta de Google para entrar en un clic y gestiona tus tareas futuras.',
    tips: [
      'En el menú lateral, el botón unificado "Break / Sesión / Salir" te permite registrar Break (Comida, Descanso, Permiso u Otro), cerrar sesión o salir de la app.',
    ],
    icon: UserCircle,
  },
  {
    id: 'restaurante',
    moduleKey: 'restaurante',
    title: 'Restaurante y Cocina',
    description:
      'Gestiona mesas, comandas en tiempo real para cocina y el menú del día con alertas instantáneas.',
    tips: ['Cada cambio de estado notifica al mesero automáticamente.'],
    icon: Utensils,
  },
  {
    id: 'gimnasio',
    moduleKey: 'gimnasio',
    title: 'Gimnasio, Socios y Rutinas',
    description:
      'Administra membresías, pagos, promociones, asistencias y rutinas visuales para coaches y clientes.',
    tips: ['Los socios ven sus rutinas asignadas y control de visitas desde el mismo sistema.'],
    icon: Dumbbell,
  },
  {
    id: 'admin',
    moduleKey: 'admin',
    title: 'Configuración y Tutorial',
    description:
      'Personaliza el sistema, gestiona usuarios y permisos, y reinicia este tutorial completo o por apartado cuando lo necesites.',
    tips: ['Desde Preferencias también puedes volver a abrir cualquier sección del tutorial.'],
    icon: Settings,
  },
];

interface TutorialOverlayProps {
  open: boolean;
  initialSectionId?: string | null;
  onNavigateModule?: (key: ModuleKey) => void;
  onComplete: () => void;
  onClose: () => void;
}

export const TutorialOverlay: React.FC<TutorialOverlayProps> = ({
  open,
  initialSectionId,
  onNavigateModule,
  onComplete,
  onClose,
}) => {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (!open) return;
    if (initialSectionId) {
      const found = TUTORIAL_SECTIONS.findIndex((s) => s.id === initialSectionId);
      setIndex(found >= 0 ? found : 0);
    } else {
      setIndex(0);
    }
  }, [open, initialSectionId]);

  if (!open) return null;

  const section = TUTORIAL_SECTIONS[index];
  const Icon = section.icon;
  const isFirst = index === 0;
  const isLast = index === TUTORIAL_SECTIONS.length - 1;

  const handleGoTo = (nextIdx: number) => {
    setIndex(nextIdx);
    const target = TUTORIAL_SECTIONS[nextIdx];
    if (target && onNavigateModule) {
      onNavigateModule(target.moduleKey);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        <div className="mb-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400">
            <BookOpen className="h-5 w-5" />
            <span className="text-xs font-bold uppercase tracking-wider">
              Guía del Sistema · {index + 1} / {TUTORIAL_SECTIONS.length}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Section pills selector */}
        <div className="mb-4 flex gap-1.5 overflow-x-auto pb-1">
          {TUTORIAL_SECTIONS.map((s, i) => (
            <button
              key={s.id}
              type="button"
              onClick={() => handleGoTo(i)}
              className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                i === index
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {i + 1}. {s.title.split(' ')[0]}
            </button>
          ))}
        </div>

        <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-5 dark:border-blue-900/50 dark:bg-blue-950/30">
          <div className="mb-2 flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white">
              <Icon className="h-5 w-5" />
            </div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">{section.title}</h2>
          </div>
          <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200">
            {section.description}
          </p>
          <ul className="mt-3 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
            {section.tips.map((tip) => (
              <li key={tip} className="flex items-start gap-2">
                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-500" />
                <span>{tip}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-5 flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={isFirst}
            onClick={() => handleGoTo(index - 1)}
            className="inline-flex min-h-[42px] items-center gap-1 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200"
          >
            <ChevronLeft className="h-4 w-4" />
            <span>Anterior</span>
          </button>

          <div className="flex gap-2">
            {onNavigateModule && (
              <button
                type="button"
                onClick={() => {
                  onNavigateModule(section.moduleKey);
                  onClose();
                }}
                className="min-h-[42px] rounded-xl border border-blue-500/40 bg-blue-500/10 px-3.5 text-xs font-semibold text-blue-600 hover:bg-blue-500/20 dark:text-blue-400"
              >
                Ir a este apartado
              </button>
            )}

            {isLast ? (
              <button
                type="button"
                onClick={onComplete}
                className="min-h-[42px] rounded-xl bg-emerald-600 px-5 text-xs font-bold text-white hover:bg-emerald-700"
              >
                Finalizar Tutorial
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleGoTo(index + 1)}
                className="inline-flex min-h-[42px] items-center gap-1 rounded-xl bg-blue-600 px-5 text-xs font-bold text-white hover:bg-blue-700"
              >
                <span>Siguiente</span>
                <ChevronRight className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
