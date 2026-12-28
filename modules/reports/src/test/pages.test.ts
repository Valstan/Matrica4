import assert from 'node:assert/strict';
import test from 'node:test';
import type { proposed_PageContext, proposed_PageParams, proposed_PageView } from '@matrica4/contract';
import buildDeadlines from '../pages/deadlines.js';

/**
 * Страница «Сроки и риски по договорам»: форма объявляет поля, а фильтры
 * отчёта строятся из тех же полей и параметров адреса.
 *
 * Отчёт показывает даты в `Europe/Moscow`, поэтому границы периода
 * проверяются через то же форматирование, что увидит человек.
 */

type Row = Record<string, string | number | null>;

const COUNTERPARTIES: readonly Row[] = [
  { id: 'c-2', name: 'Бета', deleted_at: null },
  { id: 'c-1', name: 'Альфа', deleted_at: null },
];

function context(
  params: proposed_PageParams,
  counterparties: readonly Row[] = COUNTERPARTIES,
): proposed_PageContext {
  return {
    data: {
      async listEntities() {
        return [];
      },
      async listRows(table: string) {
        return table === 'erp_counterparties' ? counterparties : [];
      },
    },
    params,
  };
}

function reportBlock(view: proposed_PageView): Record<string, unknown> {
  const block = view.blocks.find((item) => item.kind === 'report');
  assert.ok(block, 'блок отчёта на месте');
  return block as unknown as Record<string, unknown>;
}

function formBlock(view: proposed_PageView): { fields: readonly { name: string; kind: string; options?: readonly { value: string; label: string }[] }[] } {
  const block = view.blocks.find((item) => item.kind === 'form');
  assert.ok(block, 'блок формы на месте');
  return block as unknown as {
    fields: readonly { name: string; kind: string; options?: readonly { value: string; label: string }[] }[];
  };
}

/** Дата, как её показывает отчёт (Europe/Moscow). */
function shown(ms: unknown): string {
  assert.equal(typeof ms, 'number');
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(ms as number));
}

test('страница объявляет форму и отчёт без фильтров по умолчанию', async () => {
  const view = await buildDeadlines(context({}));
  const fields = formBlock(view).fields;
  assert.deepEqual(
    fields.map((field) => field.name),
    ['startMs', 'endMs', 'dueState', 'progressState', 'counterpartyIds'],
  );
  const block = reportBlock(view);
  assert.equal(block.reportKey, 'reports.contracts_deadlines');
  assert.equal(block.filters, undefined);
});

test('параметры адреса превращаются в фильтры отчёта', async () => {
  const view = await buildDeadlines(
    context({ startMs: '2026-12-01', dueState: 'overdue', progressState: 'in_progress' }),
  );
  const block = reportBlock(view);
  const filters = block.filters as Record<string, unknown>;
  assert.equal(filters.dueState, 'overdue');
  assert.equal(filters.progressState, 'in_progress');
  assert.equal(shown(filters.startMs), '01.12.2026');
});

test('границы периода — сутки в таймзоне отчёта, а не в UTC', async () => {
  const view = await buildDeadlines(context({ startMs: '2026-12-01', endMs: '2026-12-28' }));
  const filters = reportBlock(view).filters as Record<string, unknown>;
  // «с» — начало суток по Москве, «по» — последняя миллисекунда суток по Москве.
  assert.equal(shown(filters.startMs), '01.12.2026');
  assert.equal(shown(filters.endMs), '28.12.2026');
  const endMs = filters.endMs as number;
  const nextDay = endMs + 1;
  assert.equal(shown(nextDay), '29.12.2026', 'сразу после границы начинается следующий день');
});

test('мусор в адресе в фильтры не попадает', async () => {
  const view = await buildDeadlines(
    context({ startMs: 'вчера', endMs: '2026-02-31', dueState: 'nope', progressState: '' }),
  );
  assert.equal(reportBlock(view).filters, undefined);
});

test('multiselect: варианты приходят из справочника контрагентов', async () => {
  const view = await buildDeadlines(
    context({}, [
      { id: 'c-2', name: 'Бета', deleted_at: null },
      { id: 'c-1', name: 'Альфа', deleted_at: null },
      { id: 'c-1', name: 'Дубль', deleted_at: null },
      { id: 'c-3', name: 'Удалён', deleted_at: 123 },
      { id: '', name: 'Без id', deleted_at: null },
      { id: 'c-4', name: '   ', deleted_at: null },
    ]),
  );
  const field = formBlock(view).fields.find((item) => item.name === 'counterpartyIds');
  assert.ok(field, 'поле контрагентов на месте');
  assert.equal(field.kind, 'multiselect');
  // Живые строки, без дублей id, порядок — по подписи; пустое имя — «(не указан)».
  assert.deepEqual(field.options, [
    { value: 'c-1', label: 'Альфа' },
    { value: 'c-2', label: 'Бета' },
    { value: 'c-4', label: '(не указан)' },
  ]);
});

test('multiselect: отметки становятся массивом фильтра, мусор и дубликаты отбрасываются', async () => {
  const view = await buildDeadlines(
    context({ counterpartyIds: ['c-1', ' c-2 ', 'c-1', 'мусор', '', 'c-3'] }),
  );
  const filters = reportBlock(view).filters as Record<string, unknown>;
  assert.deepEqual(filters.counterpartyIds, ['c-1', 'c-2']);
});

test('multiselect: одиночный параметр — тоже массив из одного значения', async () => {
  const view = await buildDeadlines(context({ counterpartyIds: 'c-2' }));
  const filters = reportBlock(view).filters as Record<string, unknown>;
  assert.deepEqual(filters.counterpartyIds, ['c-2']);
});

test('multiselect: без отметок фильтр не включается', async () => {
  const view = await buildDeadlines(context({ counterpartyIds: ['мусор'] }));
  assert.equal(reportBlock(view).filters, undefined);
});

test('multiselect: пустой справочник — поле без вариантов, страница живёт', async () => {
  const view = await buildDeadlines(context({}, []));
  const field = formBlock(view).fields.find((item) => item.name === 'counterpartyIds');
  assert.ok(field, 'поле контрагентов на месте');
  assert.deepEqual(field.options, []);
  assert.equal(reportBlock(view).filters, undefined);
});
