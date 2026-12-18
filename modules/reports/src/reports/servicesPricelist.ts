import type {
  proposed_ReportBuilder,
  proposed_ReportColumn,
  proposed_ReportRow,
  proposed_ReportTotals,
} from '@matrica4/contract';
import {
  UNKNOWN_ENTITY_LABEL,
  asBool,
  asNumber,
  asStringArray,
  normalizeText,
  pickHumanText,
} from './shared.js';

/**
 * Отчёт «Услуги: прайс-лист» (перенос `services_pricelist` v3):
 * услуги из EAV `service`, привязка к деталям из `part`, цена неотрицательная.
 */

const REPORT_ID = 'services_pricelist';
const REPORT_TITLE = 'Услуги: прайс-лист';

const COLUMNS: readonly proposed_ReportColumn[] = [
  { key: 'serviceName', label: 'Наименование' },
  { key: 'unit', label: 'Единица измерения' },
  { key: 'priceRub', label: 'Цена (руб)', kind: 'number', align: 'right' },
  { key: 'linkedParts', label: 'Привязанные детали' },
];

const buildServicesPricelist: proposed_ReportBuilder = async (data, filters) => {
  const onlyLinkedParts = asBool(filters?.onlyLinkedParts);
  const [services, parts] = await Promise.all([
    data.listEntities('service'),
    data.listEntities('part'),
  ]);
  const partNames = new Map(
    parts.map((part) => [
      part.id,
      pickHumanText(part.attrs?.name, part.attrs?.article) || UNKNOWN_ENTITY_LABEL,
    ]),
  );
  const rows: proposed_ReportRow[] = [];

  for (const service of services) {
    const attrs = service.attrs ?? {};
    const partIds = asStringArray(attrs.part_ids);
    if (onlyLinkedParts && partIds.length === 0) continue;
    const linkedParts = partIds
      .map(
        (partId) =>
          partNames.get(partId) ??
          (normalizeText(partId, '') ? UNKNOWN_ENTITY_LABEL : ''),
      )
      .filter(Boolean)
      .join(', ');
    rows.push({
      serviceName: pickHumanText(attrs.name) || UNKNOWN_ENTITY_LABEL,
      unit: normalizeText(attrs.unit, ''),
      priceRub: Math.max(0, asNumber(attrs.price) ?? 0),
      linkedParts,
    });
  }

  rows.sort((a, b) =>
    String(a.serviceName ?? '').localeCompare(String(b.serviceName ?? ''), 'ru'),
  );

  const totalAmount = rows.reduce((sum, row) => sum + Number(row.priceRub ?? 0), 0);
  const totals: proposed_ReportTotals = {
    services: rows.length,
    avgAmountRub: rows.length > 0 ? totalAmount / rows.length : 0,
  };

  return {
    ok: true,
    reportId: REPORT_ID,
    title: REPORT_TITLE,
    subtitle: onlyLinkedParts ? 'Только услуги с привязкой к деталям' : 'Полный каталог услуг',
    columns: COLUMNS,
    rows,
    totals,
    generatedAt: Date.now(),
  };
};

export default buildServicesPricelist;
