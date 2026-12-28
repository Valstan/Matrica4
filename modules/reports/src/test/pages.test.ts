import assert from 'node:assert/strict';
import test from 'node:test';
import type { proposed_PageContext, proposed_PageView } from '@matrica4/contract';
import buildDeadlines, { DEADLINES_FIELDS } from '../pages/deadlines.js';

/**
 * Страница «Сроки и риски по договорам»: форма объявляет поля, а фильтры
 * отчёта строятся из тех же полей и параметров адреса.
 *
 * Отчёт показывает даты в `Europe/Moscow`, поэтому границы периода
 * проверяются через то же форматирование, что увидит человек.
 */

function context(params: Record<string, string>): proposed_PageContext {
  return {
    data: {
      async listEntities() {
        return [];
      },
      async listRows() {
        return [];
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
  const form = view.blocks.find((item) => item.kind === 'form');
  assert.ok(form, 'блок формы на месте');
  assert.equal(form.fields, DEADLINES_FIELDS);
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
