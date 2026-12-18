import type {
  proposed_ReportBuilder,
  proposed_ReportColumn,
  proposed_ReportRow,
  proposed_ReportTotals,
} from '@matrica4/contract';
import {
  UNKNOWN_ENTITY_LABEL,
  asNumber,
  asStringArray,
  entityLabel,
  normalizeText,
  pickHumanText,
} from './shared.js';
import { loadCounterparties } from './counterpartyOptions.js';

/**
 * Отчёт «Детали: совместимость по маркам» (перенос `parts_compatibility` v3):
 * привязки из EAV `part_engine_brand` и списки марок/количеств в карточке детали,
 * фильтры по маркам двигателей и поставщикам.
 */

const REPORT_ID = 'parts_compatibility';
const REPORT_TITLE = 'Детали: совместимость по маркам';

const COLUMNS: readonly proposed_ReportColumn[] = [
  { key: 'partName', label: 'Деталь' },
  { key: 'article', label: 'Артикул' },
  { key: 'engineBrand', label: 'Марка двигателя' },
  { key: 'assemblyUnitNumber', label: 'Номер сборочной единицы' },
  { key: 'qtyPerEngine', label: 'Количество на двигатель', kind: 'number', align: 'right' },
  { key: 'supplierName', label: 'Поставщик' },
];

const buildPartsCompatibility: proposed_ReportBuilder = async (data, filters) => {
  const brandFilter = asStringArray(filters?.brandIds);
  const supplierFilter = asStringArray(filters?.supplierIds);
  const [links, parts, brands, counterparties] = await Promise.all([
    data.listEntities('part_engine_brand'),
    data.listEntities('part'),
    data.listEntities('engine_brand'),
    loadCounterparties(data),
  ]);
  const brandOptions = new Map(
    brands.map((brand) => [brand.id, entityLabel(brand.attrs) || UNKNOWN_ENTITY_LABEL] as const),
  );
  const partsById = new Map(parts.map((part) => [part.id, part.attrs ?? {}] as const));

  const collected: Array<{ row: proposed_ReportRow; partId: string; brandId: string }> = [];
  const seenPartBrandPairs = new Set<string>();

  for (const link of links) {
    const linkAttrs = link.attrs ?? {};
    const partId = normalizeText(linkAttrs.part_id, '');
    const brandId = normalizeText(linkAttrs.engine_brand_id, '');
    if (!partId || !brandId) continue;
    if (brandFilter.length > 0 && !brandFilter.includes(brandId)) continue;
    const partAttrs = partsById.get(partId) ?? {};
    const supplierId = normalizeText(partAttrs.supplier_id, '');
    if (supplierFilter.length > 0 && (!supplierId || !supplierFilter.includes(supplierId))) {
      continue;
    }
    seenPartBrandPairs.add(`${partId}::${brandId}`);
    collected.push({
      partId,
      brandId,
      row: {
        partName: pickHumanText(partAttrs.name) || UNKNOWN_ENTITY_LABEL,
        article: normalizeText(partAttrs.article, ''),
        engineBrand:
          brandOptions.get(brandId) ??
          (pickHumanText(partAttrs.engine_brand) || UNKNOWN_ENTITY_LABEL),
        assemblyUnitNumber: normalizeText(
          linkAttrs.assembly_unit_number ?? partAttrs.assembly_unit_number,
          '',
        ),
        qtyPerEngine: Math.max(0, asNumber(linkAttrs.quantity) ?? 0),
        supplierName: supplierId
          ? counterparties.nameOf(supplierId)
          : normalizeText(partAttrs.shop, ''),
      },
    });
  }

  for (const part of parts) {
    const attrs = part.attrs ?? {};
    const brandIds = asStringArray(attrs.engine_brand_ids);
    if (brandIds.length === 0) continue;
    const qtyMapRaw = attrs.engine_brand_qty_map;
    const qtyMap =
      qtyMapRaw && typeof qtyMapRaw === 'object' && !Array.isArray(qtyMapRaw)
        ? (qtyMapRaw as Record<string, unknown>)
        : {};
    const supplierId = normalizeText(attrs.supplier_id, '');
    if (supplierFilter.length > 0 && (!supplierId || !supplierFilter.includes(supplierId))) {
      continue;
    }
    for (const brandId of brandIds) {
      if (!brandId) continue;
      if (brandFilter.length > 0 && !brandFilter.includes(brandId)) continue;
      const pairKey = `${part.id}::${brandId}`;
      if (seenPartBrandPairs.has(pairKey)) continue;
      collected.push({
        partId: part.id,
        brandId,
        row: {
          partName: pickHumanText(attrs.name) || UNKNOWN_ENTITY_LABEL,
          article: normalizeText(attrs.article, ''),
          engineBrand:
            brandOptions.get(brandId) ??
            (pickHumanText(attrs.engine_brand) || UNKNOWN_ENTITY_LABEL),
          assemblyUnitNumber: normalizeText(attrs.assembly_unit_number, ''),
          qtyPerEngine: Math.max(0, asNumber(qtyMap[brandId]) ?? 0),
          supplierName: supplierId
            ? counterparties.nameOf(supplierId)
            : normalizeText(attrs.shop, ''),
        },
      });
    }
  }

  collected.sort(
    (a, b) =>
      String(a.row.engineBrand ?? '').localeCompare(String(b.row.engineBrand ?? ''), 'ru') ||
      String(a.row.partName ?? '').localeCompare(String(b.row.partName ?? ''), 'ru') ||
      String(a.row.assemblyUnitNumber ?? '').localeCompare(
        String(b.row.assemblyUnitNumber ?? ''),
        'ru',
      ),
  );

  const uniquePartIds = new Set<string>();
  const uniqueBrandIds = new Set<string>();
  let totalQty = 0;
  for (const item of collected) {
    if (item.partId) uniquePartIds.add(item.partId);
    if (item.brandId) uniqueBrandIds.add(item.brandId);
    totalQty += Math.max(0, Number(item.row.qtyPerEngine ?? 0));
  }
  const rows = collected.map((item) => item.row);
  const totals: proposed_ReportTotals = {
    parts: uniquePartIds.size,
    brands: uniqueBrandIds.size,
    totalQty,
  };

  return {
    ok: true,
    reportId: REPORT_ID,
    title: REPORT_TITLE,
    subtitle: rows.length > 0 ? `Строк: ${rows.length}` : 'Нет данных',
    columns: COLUMNS,
    rows,
    totals,
    generatedAt: Date.now(),
  };
};

export default buildPartsCompatibility;
