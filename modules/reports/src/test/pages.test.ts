import assert from 'node:assert/strict';
import test from 'node:test';
import type { proposed_PageContext, proposed_PageView } from '@matrica4/contract';
import buildDeadlines, { DEADLINES_FIELDS } from '../pages/deadlines.js';

/**
 * Страница «Сроки и риски по договорам»: форма объявляет поля, а фильтры
 * отчёта строятся из тех же полей и параметров адреса.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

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
  assert.deepEqual(block.filters, {
    startMs: Date.UTC(2026, 11, 1),
    dueState: 'overdue',
    progressState: 'in_progress',
  });
});

test('верхняя граница периода — конец суток, а не начало', async () => {
  const view = await buildDeadlines(context({ endMs: '2026-12-28' }));
  const block = reportBlock(view);
  assert.deepEqual(block.filters, { endMs: Date.UTC(2026, 11, 28) + DAY_MS - 1 });
});

test('мусор в адресе в фильтры не попадает', async () => {
  const view = await buildDeadlines(
    context({ startMs: 'вчера', endMs: '2026-02-31', dueState: 'nope', progressState: '' }),
  );
  assert.equal(reportBlock(view).filters, undefined);
});
