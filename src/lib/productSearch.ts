import type { ProductItem } from '../types/erp';

export function getProductSuppliers(product: ProductItem): string[] {
  const set = new Set<string>();
  for (const s of product.proveedores || []) {
    const clean = s.trim();
    if (clean) set.add(clean);
  }
  for (const pc of product.proveedores_costos || []) {
    const clean = (pc.prov || '').trim();
    if (clean) set.add(clean);
  }
  return Array.from(set);
}

/**
 * Shared search & sorting rule for Products and POS:
 * Always rank Code matches first (exact -> prefix -> contains),
 * then Description matches (prefix -> contains).
 */
export function filterAndSortProducts(
  products: ProductItem[],
  query: string,
  options?: {
    supplier?: string;
    onlyMissing?: boolean;
  }
): ProductItem[] {
  const q = query.trim().toLowerCase();
  const supFilter = (options?.supplier || '').trim().toLowerCase();
  const onlyMissing = Boolean(options?.onlyMissing);

  const ranked: Array<{ item: ProductItem; rank: number }> = [];

  for (const item of products) {
    if (onlyMissing && (Number(item.stock) || 0) > 0) continue;

    if (supFilter && supFilter !== 'todos') {
      const sups = getProductSuppliers(item).map((s) => s.toLowerCase());
      if (!sups.some((s) => s === supFilter || s.includes(supFilter))) continue;
    }

    if (!q) {
      ranked.push({ item, rank: 10 });
      continue;
    }

    const mainCode = (item.codigo || '').toLowerCase();
    const allCodes = [mainCode, ...(item.codigos || []).map((c) => (c || '').toLowerCase())].filter(Boolean);
    const desc = (item.descripcion || '').toLowerCase();
    const compat = (item.compatibilidad || '').toLowerCase();
    const cat = `${item.categoria || ''} ${item.departamento || ''}`.toLowerCase();
    const supsText = getProductSuppliers(item).join(' ').toLowerCase();

    let rank = 999;
    if (allCodes.some((c) => c === q)) rank = 0;
    else if (allCodes.some((c) => c.startsWith(q))) rank = 1;
    else if (allCodes.some((c) => c.includes(q))) rank = 2;
    else if (desc.startsWith(q)) rank = 3;
    else if (desc.includes(q)) rank = 4;
    else if (compat.includes(q)) rank = 5;
    else if (supsText.includes(q)) rank = 6;
    else if (cat.includes(q)) rank = 7;

    if (rank < 999) ranked.push({ item, rank });
  }

  ranked.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    return (a.item.codigo || '').localeCompare(b.item.codigo || '', 'es', { numeric: true });
  });

  return ranked.map((r) => r.item);
}

export function getProductPriceLevels(p: ProductItem): Array<{ level: number; label: string; value: number }> {
  const levels: Array<{ level: number; label: string; value: number }> = [];
  const withTax = p.precios_con_impuesto || [];
  const withoutTax = p.precios || [];
  const maxLen = Math.max(withTax.length, withoutTax.length, 3);
  for (let i = 0; i < Math.min(maxLen, 3); i++) {
    const raw = withTax[i] ?? withoutTax[i] ?? (i === 0 ? p.precio_1 : 0);
    const val = Number(raw) || 0;
    levels.push({
      level: i + 1,
      label: `P${i + 1}`,
      value: i === 0 && val <= 0 ? Number(p.precio_1) || 0 : val,
    });
  }
  return levels;
}
