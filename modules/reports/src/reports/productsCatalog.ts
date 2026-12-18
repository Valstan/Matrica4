import type {
  proposed_ReportBuilder,
  proposed_ReportColumn,
  proposed_ReportEntity,
  proposed_ReportRow,
  proposed_ReportTotals,
} from '@matrica4/contract';
import { asNumber, text } from './shared.js';

/**
 * Отчёт «Товары: каталог» (перенос пресета `products_catalog` v3).
 * Читает только `listEntities('product')`; пустой артикул/единица — пустые
 * строки, цена не отрицательная, как в v3 (`Math.max(0, ...)`).
 */

const REPORT_ID = 'products_catalog';
const REPORT_TITLE = 'Товары: каталог';
const UNKNOWN_NAME = '(без названия)';

const COLUMNS: readonly proposed_ReportColumn[] = [
  { key: 'productName', label: 'Наименование' },
  { key: 'article', label: 'Артикул' },
  { key: 'unit', label: 'Единица измерения' },
  { key: 'priceRub', label: 'Цена (руб)', kind: 'number', align: 'right' },
];

function productName(attrs: Readonly<Record<string, unknown>>): string {
  return text(attrs.name) || UNKNOWN_NAME;
}

function compareProducts(a: proposed_ReportEntity, b: proposed_ReportEntity): number {
  return (
    productName(a.attrs).localeCompare(productName(b.attrs), 'ru') ||
    a.id.localeCompare(b.id)
  );
}

const buildProductsCatalog: proposed_ReportBuilder = async (data) => {
  const entities = [...(await data.listEntities('product'))].sort(compareProducts);
  const rows: proposed_ReportRow[] = [];
  let totalAmountRub = 0;

  for (const entity of entities) {
    const attrs = entity.attrs ?? {};
    const priceRub = Math.max(0, asNumber(attrs.price) ?? 0);
    totalAmountRub += priceRub;
    rows.push({
      productName: productName(attrs),
      article: text(attrs.article),
      unit: text(attrs.unit),
      priceRub,
    });
  }

  const totals: proposed_ReportTotals = {
    products: rows.length,
    totalAmountRub,
    avgAmountRub: rows.length > 0 ? totalAmountRub / rows.length : 0,
  };

  return {
    ok: true,
    reportId: REPORT_ID,
    title: REPORT_TITLE,
    subtitle: 'Полный каталог товаров',
    columns: COLUMNS,
    rows,
    totals,
    generatedAt: Date.now(),
  };
};

export default buildProductsCatalog;
