import type {
  proposed_ReportBuilder,
  proposed_ReportColumn,
  proposed_ReportPrintLayout,
  proposed_ReportRow,
  proposed_ReportTotals,
} from '@matrica4/contract';
import {
  UNKNOWN_CONTRACT_LABEL,
  asNumber,
  asStringArray,
  normalizeText,
  parseContractSections,
} from './shared.js';
import { loadStrictContracts, loadStrictCounterparties } from './strictContracts.js';
import { UNKNOWN_COUNTERPARTY_LABEL, loadCounterparties } from './counterpartyOptions.js';
import { contractLabelOf } from './contractHelpers.js';
import {
  engineNumberHaystack,
  engineSectionToken,
  resolveEngineCustomerId,
  resolveEngineFlowState,
} from './engineHelpers.js';

/**
 * Отчёт «Движение двигателей по заказчикам» (перенос `engine_flow_by_counterparty` v3).
 *
 * Иерархия строк: год прихода → заказчик → договор (раздел) → марка. Все
 * счётчики, фильтры, итоги и сноски методики перенесены; источник данных —
 * EAV-карточки двигателей, справочник марок и договоры/контрагенты из строгих
 * таблиц.
 *
 * Осознанное упрощение относительно v3: порт v4 не читает `operations`
 * (`repair_history_entry`, `engine_inventory`), строки листов дефектовки и
 * критерий утиля по деталям. Поэтому отгрузка и утиль определяются только
 * флагами и датами карточки двигателя — см. сноску в отчёте и `docs/ROADMAP.md`.
 */

const REPORT_ID = 'engine_flow_by_counterparty';
const REPORT_TITLE = 'Движение двигателей по заказчикам';

const NO_YEAR_KEY = '0000';
const NO_YEAR_LABEL = 'Без даты прихода';
const NO_COUNTERPARTY_LABEL = '(без заказчика)';
const NO_CONTRACT_LABEL = '(без договора)';
const NO_BRAND_KEY = '(без марки)';
const NO_BRAND_LABEL = '(марка не указана)';

/** Колонки, которые нельзя скрыть печатью: на них держится иерархия. */
const REQUIRED_COLUMN_KEYS = [
  'yearLabel',
  'counterpartyLabel',
  'contractShortLabel',
  'engineBrand',
] as const;

const COLUMNS: readonly proposed_ReportColumn[] = [
  { key: 'yearLabel', label: 'Год прихода' },
  { key: 'counterpartyLabel', label: 'Заказчик' },
  { key: 'contractShortLabel', label: 'Договор' },
  { key: 'contractFullLabel', label: 'Договор, полный №' },
  { key: 'engineBrand', label: 'Марка' },
  { key: 'arrivedQty', label: 'Пришло, шт', kind: 'number', align: 'right' },
  { key: 'shippedQty', label: 'Отправлено заказчику, шт', kind: 'number', align: 'right' },
  { key: 'scrapTotalQty', label: 'Утиль всего, шт', kind: 'number', align: 'right' },
  { key: 'scrapAtFactoryQty', label: 'Утиль на заводе, шт', kind: 'number', align: 'right' },
  { key: 'scrapSentQty', label: 'Утиль отправлен, шт', kind: 'number', align: 'right' },
  { key: 'atFactoryQty', label: 'На заводе, шт', kind: 'number', align: 'right' },
  { key: 'inRepairQty', label: 'Из них в ремонте, шт', kind: 'number', align: 'right' },
];

interface FlowAgg {
  yearKey: string;
  yearLabel: string;
  counterpartyKey: string;
  counterpartyLabel: string;
  contractKey: string;
  contractSortKey: string;
  contractShortLabel: string;
  contractFullLabel: string;
  brandKey: string;
  brandLabel: string;
  arrived: number;
  shipped: number;
  scrapSent: number;
  scrapAtFactory: number;
  atFactory: number;
  inRepair: number;
}

function matchesSelect(value: boolean, state: string, yesLabel = 'yes'): boolean {
  if (state === 'all') return true;
  return state === yesLabel ? value : !value;
}

function resolvePrintLayout(
  raw: unknown,
  sections: Readonly<Record<string, boolean>>,
): proposed_ReportPrintLayout {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
  const basePx = asNumber(source.basePx) ?? 14;
  const headerPx = asNumber(source.headerPx) ?? 11;
  const hidden = asStringArray(source.hidden).filter(
    (key) => !(REQUIRED_COLUMN_KEYS as readonly string[]).includes(key),
  );
  const fontPxRaw =
    source.fontPx && typeof source.fontPx === 'object' && !Array.isArray(source.fontPx)
      ? (source.fontPx as Record<string, unknown>)
      : {};
  const fontPx: Record<string, number> = { contractFullLabel: 9 };
  for (const [key, value] of Object.entries(fontPxRaw)) {
    const px = asNumber(value);
    if (px != null && px > 0) fontPx[key] = px;
  }
  return { basePx, headerPx, hidden, fontPx, sections: { ...sections } };
}

const buildEngineFlowByCounterparty: proposed_ReportBuilder = async (data, filters) => {
  const arrivalStartMs = asNumber(filters?.arrivalStartMs);
  const arrivalEndMs = asNumber(filters?.arrivalEndMs);
  const shippingStartMs = asNumber(filters?.shippingStartMs);
  const shippingEndMs = asNumber(filters?.shippingEndMs);
  const counterpartyFilter = asStringArray(filters?.counterpartyIds);
  const contractFilter = asStringArray(filters?.contractIds);
  const brandFilter = asStringArray(filters?.brandIds);
  const scrapFilter = normalizeText(filters?.scrapFilter, 'all');
  const onSiteFilter = normalizeText(filters?.onSiteFilter, 'all');
  const repairActiveFilter = normalizeText(filters?.repairActiveFilter, 'all');
  const sectionFilter = normalizeText(filters?.contractSectionFilter, 'all');
  const numberQuery = normalizeText(filters?.engineNumberQuery, '').toLowerCase();
  const yearOrder = normalizeText(filters?.yearOrder, 'desc') === 'asc' ? 'asc' : 'desc';
  const showBrandSummary = filters?.showBrandSummary !== false;
  const showContractSubtotals = filters?.showContractSubtotals !== false;

  const [engines, contracts, strictCounterparties, eavCounterparties, brands] = await Promise.all([
    data.listEntities('engine'),
    loadStrictContracts(data),
    loadStrictCounterparties(data),
    // Поставщики и прочие контрагенты остались на EAV; их отсутствие не роняет отчёт.
    loadCounterparties(data).catch(() => null),
    data.listEntities('engine_brand').catch(() => []),
  ]);

  const counterpartyLabelOf = (id: string): string => {
    if (!id) return NO_COUNTERPARTY_LABEL;
    const strict = strictCounterparties.nameOf(id);
    if (strict !== UNKNOWN_COUNTERPARTY_LABEL) return strict;
    const eav = eavCounterparties?.nameOf(id);
    if (eav && eav !== UNKNOWN_COUNTERPARTY_LABEL) return eav;
    return NO_COUNTERPARTY_LABEL;
  };

  const contractLabelById = new Map(
    contracts.map((contract) => [contract.id, contractLabelOf(contract.attrs)] as const),
  );
  const contractCustomerById = new Map(
    contracts.map((contract) => {
      const attrs = contract.attrs ?? {};
      const sections = parseContractSections(attrs);
      return [
        contract.id,
        normalizeText(sections.primary.customerId ?? attrs.customer_id, ''),
      ] as const;
    }),
  );
  const brandLabels = new Map(
    brands.map((brand) => [brand.id, normalizeText(brand.attrs?.name, '')] as const),
  );

  const groups = new Map<string, FlowAgg>();
  for (const engine of engines) {
    const attrs = engine.attrs ?? {};
    if (numberQuery && !engineNumberHaystack(engine).includes(numberQuery)) continue;

    const state = resolveEngineFlowState(attrs);
    if (arrivalStartMs != null || arrivalEndMs != null) {
      if (state.arrivalMs == null) continue;
      if (arrivalStartMs != null && state.arrivalMs < arrivalStartMs) continue;
      if (arrivalEndMs != null && state.arrivalMs > arrivalEndMs) continue;
    }
    if (shippingStartMs != null || shippingEndMs != null) {
      if (state.shippingDateMs == null) continue;
      if (shippingStartMs != null && state.shippingDateMs < shippingStartMs) continue;
      if (shippingEndMs != null && state.shippingDateMs > shippingEndMs) continue;
    }

    const contractId = normalizeText(attrs.contract_id, '');
    if (contractFilter.length > 0 && !contractFilter.includes(contractId)) continue;

    const customerId = resolveEngineCustomerId(
      attrs,
      contractId ? (contractCustomerById.get(contractId) ?? '') : '',
    );
    if (counterpartyFilter.length > 0 && !counterpartyFilter.includes(customerId)) continue;

    const brandId = normalizeText(attrs.engine_brand_id, '');
    if (brandFilter.length > 0 && !brandFilter.includes(brandId)) continue;

    if (!matchesSelect(state.scrap, scrapFilter)) continue;
    if (!matchesSelect(state.atFactory, onSiteFilter)) continue;
    if (!matchesSelect(state.repairActive, repairActiveFilter)) continue;

    const section = engineSectionToken(attrs.contract_section_number);
    if (sectionFilter === 'primary' && section.isAddon) continue;
    if (sectionFilter === 'addon' && !section.isAddon) continue;

    const year = state.arrivalMs != null ? new Date(state.arrivalMs).getFullYear() : null;
    const yearKey = year != null ? String(year) : NO_YEAR_KEY;
    const yearLabel = year != null ? String(year) : NO_YEAR_LABEL;
    const counterpartyKey = customerId || NO_COUNTERPARTY_LABEL;
    const contractKey = contractId ? `${contractId}|${section.token}` : NO_CONTRACT_LABEL;
    const contractFullLabel = contractId
      ? (contractLabelById.get(contractId) ?? UNKNOWN_CONTRACT_LABEL)
      : NO_CONTRACT_LABEL;
    const contractShortLabel = section.isAddon
      ? `${contractFullLabel} / ${section.token}`
      : contractFullLabel;
    const brandKey = brandId || NO_BRAND_KEY;
    const brandLabel =
      (brandId ? brandLabels.get(brandId) : '') ||
      normalizeText(attrs.engine_brand, '') ||
      NO_BRAND_LABEL;

    const key = [yearKey, counterpartyKey, contractKey, brandKey].join('\u0000');
    let agg = groups.get(key);
    if (!agg) {
      agg = {
        yearKey,
        yearLabel,
        counterpartyKey,
        counterpartyLabel: counterpartyLabelOf(customerId),
        contractKey,
        contractSortKey: `${contractFullLabel}|${section.token}`,
        contractShortLabel,
        contractFullLabel,
        brandKey,
        brandLabel,
        arrived: 0,
        shipped: 0,
        scrapSent: 0,
        scrapAtFactory: 0,
        atFactory: 0,
        inRepair: 0,
      };
      groups.set(key, agg);
    }
    agg.arrived += 1;
    if (state.shipped) agg.shipped += 1;
    if (state.scrapSent) agg.scrapSent += 1;
    if (state.scrapAtFactory) agg.scrapAtFactory += 1;
    if (state.atFactory) agg.atFactory += 1;
    if (state.inRepair) agg.inRepair += 1;
  }

  const aggs = [...groups.values()].sort((a, b) => {
    if (a.yearKey !== b.yearKey) {
      // Блок «Без даты прихода» всегда последний, как в v3.
      if (a.yearKey === NO_YEAR_KEY) return 1;
      if (b.yearKey === NO_YEAR_KEY) return -1;
      return yearOrder === 'asc'
        ? a.yearKey.localeCompare(b.yearKey)
        : b.yearKey.localeCompare(a.yearKey);
    }
    return (
      a.counterpartyLabel.localeCompare(b.counterpartyLabel, 'ru') ||
      a.contractSortKey.localeCompare(b.contractSortKey, 'ru') ||
      a.brandLabel.localeCompare(b.brandLabel, 'ru')
    );
  });

  const rows: proposed_ReportRow[] = aggs.map((agg) => ({
    yearLabel: agg.yearLabel,
    counterpartyLabel: agg.counterpartyLabel,
    contractShortLabel: agg.contractShortLabel,
    contractFullLabel: agg.contractFullLabel,
    engineBrand: agg.brandLabel,
    arrivedQty: agg.arrived,
    shippedQty: agg.shipped,
    scrapTotalQty: agg.scrapAtFactory + agg.scrapSent,
    scrapAtFactoryQty: agg.scrapAtFactory,
    scrapSentQty: agg.scrapSent,
    atFactoryQty: agg.atFactory,
    inRepairQty: agg.inRepair,
    // Служебные ключи группировки печатной формы (в колонки не входят).
    _yearKey: agg.yearKey,
    _counterpartyKey: agg.counterpartyKey,
    _contractKey: agg.contractKey,
  }));

  const grand = aggs.reduce(
    (acc, agg) => ({
      arrived: acc.arrived + agg.arrived,
      shipped: acc.shipped + agg.shipped,
      scrap: acc.scrap + agg.scrapAtFactory + agg.scrapSent,
      atFactory: acc.atFactory + agg.atFactory,
    }),
    { arrived: 0, shipped: 0, scrap: 0, atFactory: 0 },
  );
  const years = new Set(aggs.map((agg) => agg.yearKey));
  const counterpartyKeys = new Set(aggs.map((agg) => agg.counterpartyKey));
  const contractKeys = new Set(aggs.map((agg) => `${agg.counterpartyKey}|${agg.contractKey}`));

  const totals: proposed_ReportTotals = {
    years: years.size,
    counterparties: counterpartyKeys.size,
    contracts: contractKeys.size,
    arrivedQty: grand.arrived,
    shippedQty: grand.shipped,
    scrapQty: grand.scrap,
    atFactoryQty: grand.atFactory,
  };

  const scrapPct = grand.arrived > 0 ? ((grand.scrap / grand.arrived) * 100).toFixed(1) : '0.0';

  return {
    ok: true,
    reportId: REPORT_ID,
    title: REPORT_TITLE,
    subtitle: `Состояние на текущий момент · лет: ${totals.years}, заказчиков: ${totals.counterparties}, договоров: ${totals.contracts}`,
    columns: COLUMNS,
    rows,
    totals,
    printLayout: resolvePrintLayout(filters?.printLayout, {
      brandSummary: showBrandSummary,
      contractSubtotals: showContractSubtotals,
    }),
    footerNotes: [
      'Пришло = отгружено заказчику + утиль отправлен + на заводе (A = S + R + F).',
      'На заводе = утиль на заводе + в ремонте (F = SF + IR).',
      'Утиль всего = утиль на заводе + утиль отправлен (T = SF + R); в «отгружено заказчику» утильные не входят.',
      `Доля утиля: ${scrapPct}% (T из A).`,
      '«Пришло» — число заведённых карточек двигателей (повторный заезд считается отдельно).',
      'Упрощение v4: отгрузка и утиль считаются по флагам и датам карточки двигателя; операции, листы дефектовки и критерий утиля по деталям порт не читает.',
    ],
    generatedAt: Date.now(),
  };
};

export default buildEngineFlowByCounterparty;
