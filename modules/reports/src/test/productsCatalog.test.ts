import assert from 'node:assert/strict';
import test from 'node:test';
import type { proposed_ReportDataPort, proposed_ReportEntity } from '@matrica4/contract';
import buildProductsCatalog from '../reports/productsCatalog.js';

const products: proposed_ReportEntity[] = [
  {
    id: 'p-2',
    typeCode: 'product',
    attrs: { name: 'Фильтр масляный', article: 'A-100', unit: 'шт', price: 450 },
  },
  {
    id: 'p-1',
    typeCode: 'product',
    attrs: { name: 'Антифриз', article: ' A-050 ', unit: 'л', price: '1200.5' },
  },
  {
    id: 'p-3',
    typeCode: 'product',
    attrs: { name: '', price: -10 },
  },
];

function makePort(): proposed_ReportDataPort {
  return {
    async listEntities(typeCode) {
      return typeCode === 'product' ? products : [];
    },
    async listRows(table) {
      throw new Error(`неожиданное чтение таблицы ${table}`);
    },
  };
}

test('products_catalog: сортирует товары, нормализует цену и считает итоги', async () => {
  const result = await buildProductsCatalog(makePort(), undefined);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.reportId, 'products_catalog');
  assert.equal(result.title, 'Товары: каталог');
  assert.equal(result.subtitle, 'Полный каталог товаров');
  assert.deepEqual(result.columns.map((column) => column.key), [
    'productName',
    'article',
    'unit',
    'priceRub',
  ]);
  assert.deepEqual(result.rows, [
    { productName: '(без названия)', article: '', unit: '', priceRub: 0 },
    { productName: 'Антифриз', article: 'A-050', unit: 'л', priceRub: 1200.5 },
    { productName: 'Фильтр масляный', article: 'A-100', unit: 'шт', priceRub: 450 },
  ]);
  assert.deepEqual(result.totals, {
    products: 3,
    totalAmountRub: 1650.5,
    avgAmountRub: 1650.5 / 3,
  });
});

test('products_catalog: пустой каталог даёт нулевые итоги и пустой список', async () => {
  const emptyPort: proposed_ReportDataPort = {
    async listEntities() {
      return [];
    },
    async listRows() {
      return [];
    },
  };
  const result = await buildProductsCatalog(emptyPort, undefined);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.rows, []);
  assert.deepEqual(result.totals, { products: 0, totalAmountRub: 0, avgAmountRub: 0 });
});
