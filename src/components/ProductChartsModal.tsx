import React, { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Globe,
  Layers,
  Minus,
  Package,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { getProductSuppliers } from '../lib/productSearch';
import type { InventoryMovement, ProductItem, SaleRecord } from '../types/erp';

interface ProductChartsModalProps {
  open: boolean;
  product: ProductItem | null;
  ventas: SaleRecord[];
  movimientos: InventoryMovement[];
  onEditProduct?: (p: ProductItem) => void;
  onClose: () => void;
}

type RangeMode = 'semanal' | 'mensual' | 'anual';

function parseDateSafe(raw?: string): Date | null {
  if (!raw) return null;
  const iso = raw.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  const dmy = raw.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (dmy) return new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

const WEEK_DAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

export const ProductChartsModal: React.FC<ProductChartsModalProps> = ({
  open,
  product,
  ventas,
  movimientos,
  onEditProduct,
  onClose,
}) => {
  const [range, setRange] = useState<RangeMode>('semanal');

  const purchasePoints = useMemo(() => {
    if (!product) return [];
    const list = [...(product.historial_precios_compra || [])];
    if (list.length === 0 && (Number(product.costo_neto) || 0) > 0) {
      list.push({
        fecha: 'Actual',
        costo: Number(product.costo_neto),
        proveedor: getProductSuppliers(product)[0],
      });
    }
    return list;
  }, [product]);

  const priceDelta = useMemo(() => {
    if (purchasePoints.length < 2) return null;
    const prev = Number(purchasePoints[purchasePoints.length - 2].costo) || 0;
    const curr = Number(purchasePoints[purchasePoints.length - 1].costo) || 0;
    const diff = curr - prev;
    const pct = prev > 0 ? (diff / prev) * 100 : 0;
    return { prev, curr, diff, pct };
  }, [purchasePoints]);

  const salesBuckets = useMemo(() => {
    if (!product) return [];
    const code = product.codigo.toLowerCase();
    const map = new Map<string, { label: string; units: number; revenue: number; order: number }>();

    if (range === 'semanal') {
      WEEK_DAYS.forEach((d, i) => map.set(String(i), { label: d, units: 0, revenue: 0, order: i }));
    } else if (range === 'mensual') {
      for (let d = 1; d <= 31; d++) {
        map.set(String(d), { label: String(d), units: 0, revenue: 0, order: d });
      }
    } else {
      MONTHS.forEach((m, i) => map.set(String(i), { label: m, units: 0, revenue: 0, order: i }));
    }

    const now = new Date();
    for (const s of ventas) {
      const dt = parseDateSafe(s.fecha_registro);
      if (!dt) continue;
      if (range === 'mensual' && (dt.getMonth() !== now.getMonth() || dt.getFullYear() !== now.getFullYear())) {
        continue;
      }
      if (range === 'anual' && dt.getFullYear() !== now.getFullYear()) continue;

      for (const line of s.productos || []) {
        if ((line.codigo || '').toLowerCase() !== code) continue;
        const key =
          range === 'semanal'
            ? String(dt.getDay())
            : range === 'mensual'
            ? String(dt.getDate())
            : String(dt.getMonth());
        const b = map.get(key);
        if (b) {
          b.units += Number(line.cantidad) || 0;
          b.revenue += (Number(line.cantidad) || 0) * (Number(line.precio_venta) || 0);
        }
      }
    }

    return Array.from(map.values()).sort((a, b) => a.order - b.order);
  }, [product, ventas, range]);

  const productMovements = useMemo(() => {
    if (!product) return [];
    const code = product.codigo.toLowerCase();
    return [...movimientos]
      .filter((m) => (m.codigo || '').toLowerCase() === code)
      .reverse()
      .slice(0, 40);
  }, [product, movimientos]);

  if (!open || !product) return null;

  const suppliers = getProductSuppliers(product);
  const totalUnitsSold = salesBuckets.reduce((s, b) => s + b.units, 0);
  const totalRevenue = salesBuckets.reduce((s, b) => s + b.revenue, 0);
  const maxUnits = Math.max(1, ...salesBuckets.map((b) => b.units));
  const peakBucket = salesBuckets.reduce(
    (best, cur) => (cur.units > (best?.units || 0) ? cur : best),
    null as (typeof salesBuckets)[number] | null
  );

  // SVG line chart coordinates for purchase price history
  const svgW = 520;
  const svgH = 160;
  const padX = 36;
  const padY = 20;
  const costs = purchasePoints.map((p) => Number(p.costo) || 0);
  const minCost = Math.min(...costs, 0);
  const maxCost = Math.max(...costs, minCost + 1);
  const costSpan = Math.max(0.01, maxCost - minCost);
  const pointsCoord = purchasePoints.map((p, i) => {
    const x =
      purchasePoints.length === 1
        ? svgW / 2
        : padX + (i / (purchasePoints.length - 1)) * (svgW - padX * 2);
    const y = svgH - padY - ((Number(p.costo) - minCost) / costSpan) * (svgH - padY * 2);
    return { ...p, x, y };
  });
  const polylinePoints = pointsCoord.map((pt) => `${pt.x},${pt.y}`).join(' ');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 backdrop-blur-sm sm:p-5">
      <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:p-6">
        <div className="mb-4 flex items-start justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Package className="h-5 w-5 text-blue-600 dark:text-blue-400" />
              <span className="font-mono text-xs font-bold text-blue-600 dark:text-blue-400">
                {product.codigo}
              </span>
              <span
                className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-bold ${
                  product.stock <= 0
                    ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                    : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                }`}
              >
                Stock: {product.stock} {product.unidad}
              </span>
            </div>
            <h2 className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
              {product.descripcion}
            </h2>
            {suppliers.length > 0 && (
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Proveedores: {suppliers.join(' · ')}
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {onEditProduct && (
              <button
                type="button"
                onClick={() => onEditProduct(product)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-indigo-600 px-3 text-xs font-bold text-white hover:bg-indigo-700"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Editar / IA</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* AI Specs if present */}
        {(product.compatibilidad || product.medidas || product.especificaciones) && (
          <div className="mb-5 grid grid-cols-1 gap-3 rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 text-xs dark:border-indigo-900/50 dark:bg-indigo-950/30 sm:grid-cols-3">
            {product.compatibilidad && (
              <div>
                <div className="font-bold text-indigo-700 dark:text-indigo-300">Compatibilidad</div>
                <p className="mt-0.5 whitespace-pre-wrap text-slate-700 dark:text-slate-300">
                  {product.compatibilidad}
                </p>
              </div>
            )}
            {product.medidas && (
              <div>
                <div className="font-bold text-indigo-700 dark:text-indigo-300">Medidas</div>
                <p className="mt-0.5 whitespace-pre-wrap text-slate-700 dark:text-slate-300">
                  {product.medidas}
                </p>
              </div>
            )}
            {product.especificaciones && (
              <div>
                <div className="font-bold text-indigo-700 dark:text-indigo-300">Especificaciones</div>
                <p className="mt-0.5 whitespace-pre-wrap text-slate-700 dark:text-slate-300">
                  {product.especificaciones}
                </p>
              </div>
            )}
            {product.fuentes_ia && product.fuentes_ia.length > 0 && (
              <div className="sm:col-span-3">
                <div className="mb-1 flex items-center gap-1 font-bold text-indigo-700 dark:text-indigo-300">
                  <Globe className="h-3.5 w-3.5" />
                  <span>Fuentes consultadas en línea</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {product.fuentes_ia.map((src) => (
                    <a
                      key={src.url}
                      href={src.url}
                      target="_blank"
                      rel="noreferrer"
                      className="max-w-[260px] truncate rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-medium text-blue-600 hover:underline dark:border-indigo-800 dark:bg-slate-900 dark:text-blue-400"
                    >
                      {src.title || src.url}
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* PURCHASE PRICE HISTORY CHART */}
        <section className="mb-5 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <TrendingUp className="h-4 w-4 text-amber-500" />
              <span>Historial de Precio de Compra</span>
            </h3>
            {priceDelta && (
              <div
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-mono text-xs font-bold tabular-nums ${
                  priceDelta.diff > 0
                    ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                    : priceDelta.diff < 0
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {priceDelta.diff > 0 ? (
                  <ArrowUpRight className="h-3.5 w-3.5" />
                ) : priceDelta.diff < 0 ? (
                  <ArrowDownRight className="h-3.5 w-3.5" />
                ) : (
                  <Minus className="h-3.5 w-3.5" />
                )}
                <span>
                  {priceDelta.diff > 0 ? 'Subió' : priceDelta.diff < 0 ? 'Bajó' : 'Sin cambio'}{' '}
                  {Math.abs(priceDelta.pct).toFixed(1)}% (${priceDelta.prev.toFixed(2)} → $
                  {priceDelta.curr.toFixed(2)})
                </span>
              </div>
            )}
          </div>

          <div className="overflow-x-auto">
            <svg viewBox={`0 0 ${svgW} ${svgH}`} className="h-44 w-full min-w-[340px]">
              <line x1={padX} y1={svgH - padY} x2={svgW - padX} y2={svgH - padY} className="stroke-slate-300 dark:stroke-slate-700" strokeWidth="1" />
              <line x1={padX} y1={padY} x2={padX} y2={svgH - padY} className="stroke-slate-300 dark:stroke-slate-700" strokeWidth="1" />
              {pointsCoord.length > 1 && (
                <polyline
                  fill="none"
                  className="stroke-amber-500"
                  strokeWidth="3"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={polylinePoints}
                />
              )}
              {pointsCoord.map((pt, idx) => (
                <g key={`${pt.fecha}_${idx}`}>
                  <circle cx={pt.x} cy={pt.y} r="5" className="fill-amber-500 stroke-white dark:stroke-slate-900" strokeWidth="2" />
                  <text
                    x={pt.x}
                    y={Math.max(12, pt.y - 10)}
                    textAnchor="middle"
                    className="fill-slate-800 text-[10px] font-bold dark:fill-slate-100"
                  >
                    ${Number(pt.costo).toFixed(2)}
                  </text>
                  <text
                    x={pt.x}
                    y={svgH - 4}
                    textAnchor="middle"
                    className="fill-slate-500 text-[9px] dark:fill-slate-400"
                  >
                    {pt.fecha.slice(-5)}
                  </text>
                </g>
              ))}
            </svg>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-400">
            {purchasePoints.slice(-5).map((p, i) => (
              <span
                key={`${p.fecha}_${i}`}
                className="rounded-md border border-slate-200 bg-white px-2 py-0.5 font-mono dark:border-slate-700 dark:bg-slate-900"
              >
                {p.fecha}: ${Number(p.costo).toFixed(2)}
                {p.proveedor ? ` (${p.proveedor})` : ''}
              </span>
            ))}
            {purchasePoints.length <= 1 && (
              <span className="text-[11px] italic text-slate-500">
                Registra futuras compras o cambios de costo para visualizar si subió o bajó.
              </span>
            )}
          </div>
        </section>

        {/* SALES CHART */}
        <section className="mb-5 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <BarChart3 className="h-4 w-4 text-emerald-500" />
                <span>Gráfica de Ventas</span>
              </h3>
              <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                Total periodo: {totalUnitsSold.toFixed(0)} pzas · ${totalRevenue.toFixed(2)}
                {peakBucket && peakBucket.units > 0
                  ? ` · Mayor venta: ${peakBucket.label} (${peakBucket.units} pzas)`
                  : ''}
              </p>
            </div>
            <div className="flex gap-1 rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
              {(['semanal', 'mensual', 'anual'] as RangeMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setRange(mode)}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold capitalize transition-colors ${
                    range === mode
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <div className="flex h-44 items-end gap-1 overflow-x-auto pb-2 pt-6">
            {salesBuckets.map((b) => {
              const pct = b.units > 0 ? Math.max(8, (b.units / maxUnits) * 100) : 2;
              return (
                <div
                  key={b.label}
                  className="flex min-w-[20px] flex-1 flex-col items-center justify-end gap-1"
                  title={`${b.label}: ${b.units} pzas · $${b.revenue.toFixed(2)}`}
                >
                  {b.units > 0 && (
                    <span className="font-mono text-[10px] font-bold text-emerald-600 tabular-nums dark:text-emerald-400">
                      {b.units}
                    </span>
                  )}
                  <div
                    style={{ height: `${pct}%` }}
                    className={`w-full max-w-[34px] rounded-t-md transition-all ${
                      b.units > 0 ? 'bg-emerald-500' : 'bg-slate-200 dark:bg-slate-800'
                    }`}
                  />
                  <span className="text-[10px] text-slate-500 dark:text-slate-400">{b.label}</span>
                </div>
              );
            })}
          </div>
        </section>

        {/* MOVEMENT HISTORY WITH SUPPLIER */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Layers className="h-4 w-4 text-blue-500" />
            <span>Historial de Movimientos y Proveedores</span>
          </h3>
          {productMovements.length === 0 ? (
            <p className="py-5 text-center text-xs text-slate-500">
              Aún no hay movimientos registrados para este producto.
            </p>
          ) : (
            <div className="max-h-56 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                    <th className="py-2 pr-2">Fecha</th>
                    <th className="py-2 pr-2">Tipo</th>
                    <th className="py-2 pr-2">Proveedor</th>
                    <th className="py-2 pr-2 text-right">Cant.</th>
                    <th className="py-2 pr-2 text-right">Costo</th>
                    <th className="py-2">Referencia</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {productMovements.map((m) => (
                    <tr key={m.id}>
                      <td className="py-1.5 pr-2 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                        {m.fecha_hora}
                      </td>
                      <td className="py-1.5 pr-2 font-semibold text-slate-800 dark:text-slate-200">
                        {m.tipo}
                      </td>
                      <td className="py-1.5 pr-2 text-blue-600 dark:text-blue-400">
                        {m.proveedor || '—'}
                      </td>
                      <td
                        className={`py-1.5 pr-2 text-right font-mono font-bold tabular-nums ${
                          m.cantidad >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {m.cantidad >= 0 ? `+${m.cantidad}` : m.cantidad}
                      </td>
                      <td className="py-1.5 pr-2 text-right font-mono tabular-nums">
                        {m.costo_unitario ? `$${Number(m.costo_unitario).toFixed(2)}` : '—'}
                      </td>
                      <td className="py-1.5 text-slate-500">{m.referencia || m.usuario}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
