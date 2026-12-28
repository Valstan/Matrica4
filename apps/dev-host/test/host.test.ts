import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { Kernel } from '@matrica4/kernel';
import { createReportDataPort } from '../src/dataSource.js';
import { createDevServer, parseFilters } from '../src/server.js';
import { renderCsv } from '../src/render.js';
import { DEMO_ALLOWED_TABLES, DEMO_ENTITY_TYPES, seedDemoData } from '../src/seed.js';

/**
 * Оболочка разработки: сид даёт данные, ядро поднимает модули, HTTP отдаёт
 * отчёты страницей/JSON/CSV. Проверяется на собранных модулях (CI: build → test).
 */

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const modulesDir = join(repoRoot, 'modules');

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function seededDatabase(seed = 20261224): DatabaseSync {
  const database = new DatabaseSync(':memory:');
  seedDemoData(database, { seed, now: Date.UTC(2026, 11, 24) });
  return database;
}

async function startStand(): Promise<{
  base: string;
  kernel: Kernel;
  port: ReturnType<typeof createReportDataPort>;
  close: () => Promise<void>;
}> {
  const stateDir = mkdtempSync(join(tmpdir(), 'm4-devhost-'));
  tempDirs.push(stateDir);
  const database = seededDatabase();
  const kernel = new Kernel({ modulesDir, stateDir, log: () => {} });
  await kernel.start();
  const port = createReportDataPort(database);
  const server = createDevServer({ kernel, data: port });
  await new Promise<void>((resolveListen) => server.listen(0, 'localhost', () => resolveListen()));
  const address = server.address();
  const portNumber = typeof address === 'object' && address !== null ? address.port : 0;
  return {
    base: `http://localhost:${portNumber}`,
    kernel,
    port,
    close: async () => {
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
      await kernel.stop();
      database.close();
    },
  };
}

describe('демо-сид', () => {
  it('детерминирован: один seed — одинаковые счётчики', () => {
    const first = seedDemoData(new DatabaseSync(':memory:'), { seed: 7, now: 1_700_000_000_000 });
    const second = seedDemoData(new DatabaseSync(':memory:'), { seed: 7, now: 1_700_000_000_000 });
    expect(second).toEqual(first);
    expect(first.entityTypes).toBe(DEMO_ENTITY_TYPES.length);
    expect(first.entities).toBeGreaterThan(400);
    expect(first.attributeValues).toBeGreaterThan(1500);
    expect(first.workshops).toBeGreaterThan(0);
    expect(first.children).toBeGreaterThan(0);
  });

  it('масштаб увеличивает объём', () => {
    const base = seedDemoData(new DatabaseSync(':memory:'), { seed: 7, now: 1_700_000_000_000 });
    const bigger = seedDemoData(new DatabaseSync(':memory:'), {
      seed: 7,
      now: 1_700_000_000_000,
      scale: 3,
    });
    expect(bigger.entities).toBeGreaterThan(base.entities * 2);
  });

  it('порту разрешены только типы и таблицы стенда', () => {
    const database = seededDatabase();
    const port = createReportDataPort(database);
    expect(DEMO_ALLOWED_TABLES).toContain('directory_workshops');
    return port
      .listEntities('employee')
      .then((employees) => {
        expect(employees.length).toBeGreaterThan(10);
        return port.listRows('erp_employee_children');
      })
      .then((children) => {
        expect(children.length).toBeGreaterThan(0);
        return expect(port.listRows('users')).rejects.toThrow('не разрешена');
      })
      .finally(() => database.close());
  });
});

describe('оболочка', () => {
  it('поднимает ядро и отдаёт все отчёты модуля', async () => {
    const stand = await startStand();
    const database = seededDatabase();
    const port = createReportDataPort(database);
    try {
      const list = stand.kernel.reports.list();
      expect(list.length).toBeGreaterThanOrEqual(11);
      for (const descriptor of list) {
        const result = await stand.kernel.reports.execute(descriptor.key, port, undefined);
        expect(result.ok, `${descriptor.key}: ${result.ok ? '' : result.error}`).toBe(true);
      }
    } finally {
      database.close();
      await stand.close();
    }
  });

  it('HTTP: список, отчёт, CSV, health, ошибки', async () => {
    const stand = await startStand();
    try {
      const listResponse = await fetch(`${stand.base}/api/reports`);
      expect(listResponse.status).toBe(200);
      const list = (await listResponse.json()) as Array<{ key: string }>;
      expect(list.some((item) => item.key === 'reports.employees_roster')).toBe(true);

      const pageResponse = await fetch(`${stand.base}/`);
      expect(pageResponse.status).toBe(200);
      expect(await pageResponse.text()).toContain('оболочка разработки');

      const reportResponse = await fetch(
        `${stand.base}/api/reports/reports.employees_roster?filters=${encodeURIComponent('{"employmentStatus":"работает"}')}`,
      );
      expect(reportResponse.status).toBe(200);
      const report = (await reportResponse.json()) as { ok: boolean; rows: unknown[] };
      expect(report.ok).toBe(true);
      expect(report.rows.length).toBeGreaterThan(0);

      const csvResponse = await fetch(`${stand.base}/api/reports/reports.employees_roster/csv`);
      expect(csvResponse.status).toBe(200);
      expect(csvResponse.headers.get('content-type')).toContain('text/csv');
      // BOM проверяется по байтам: декодер ответа его срезает.
      const csvBytes = new Uint8Array(await csvResponse.arrayBuffer());
      expect([csvBytes[0], csvBytes[1], csvBytes[2]]).toEqual([0xef, 0xbb, 0xbf]);
      const csv = new TextDecoder('utf-8').decode(csvBytes);
      expect(csv).toContain('ФИО');

      const page = await fetch(`${stand.base}/r/reports.products_catalog`);
      expect(page.status).toBe(200);
      expect(await page.text()).toContain('Товары: каталог');

      const health = await fetch(`${stand.base}/api/health`);
      expect(health.status).toBe(200);
      const healthBody = (await health.json()) as { reports: number; activeModules: number };
      expect(healthBody.reports).toBeGreaterThanOrEqual(11);
      expect(healthBody.activeModules).toBeGreaterThan(0);

      const missing = await fetch(`${stand.base}/api/reports/reports.nope`);
      expect(missing.status).toBe(404);

      const badFilters = await fetch(
        `${stand.base}/api/reports/reports.employees_roster?filters=${encodeURIComponent('{')}`,
      );
      expect(badFilters.status).toBe(400);

      const post = await fetch(`${stand.base}/api/reports`, { method: 'POST' });
      expect(post.status).toBe(405);
    } finally {
      await stand.close();
    }
  });

  it('HTTP: страницы модулей, встроенный отчёт и параметры', async () => {
    const stand = await startStand();
    try {
      const listResponse = await fetch(`${stand.base}/api/pages`);
      expect(listResponse.status).toBe(200);
      const pages = (await listResponse.json()) as Array<{ key: string }>;
      const keys = pages.map((item) => item.key);
      expect(keys).toContain('reports.overview');
      expect(keys).toContain('reports.deadlines');
      expect(keys).toContain('sample.sample-page');

      const overview = await fetch(`${stand.base}/p/reports.overview`);
      expect(overview.status).toBe(200);
      const overviewHtml = await overview.text();
      expect(overviewHtml).toContain('Сводка по заводу');
      expect(overviewHtml).toContain('Сотрудников');
      expect(overviewHtml).toContain('/p/reports.deadlines');

      // Блок report исполняет оболочка: страница сама отчёты не строит.
      const deadlines = await fetch(`${stand.base}/p/reports.deadlines`);
      expect(deadlines.status).toBe(200);
      const deadlinesHtml = await deadlines.text();
      expect(deadlinesHtml).toContain('Контракты: сроки и риски');
      expect(deadlinesHtml).toContain('<table');

      const sample = await fetch(`${stand.base}/p/sample.sample-page?name=${encodeURIComponent('Завод')}`);
      expect(sample.status).toBe(200);
      expect(await sample.text()).toContain('Привет от модуля-образца: Завод');

      const api = await fetch(`${stand.base}/api/pages/reports.overview`);
      expect(api.status).toBe(200);
      const apiBody = (await api.json()) as { ok: boolean; view: { title: string } };
      expect(apiBody.ok).toBe(true);
      expect(apiBody.view.title).toBe('Сводка по заводу');

      const missing = await fetch(`${stand.base}/p/reports.nope`);
      expect(missing.status).toBe(404);

      const health = await fetch(`${stand.base}/api/health`);
      const healthBody = (await health.json()) as { pages: number };
      expect(healthBody.pages).toBeGreaterThanOrEqual(3);
    } finally {
      await stand.close();
    }
  });
  it('HTTP: форма страницы, параметры и дубликаты параметров', async () => {
    const stand = await startStand();
    try {
      const contracts = (html: string): number =>
        Number(/contracts: <b>([\d\s]+)<\/b>/.exec(html)?.[1]?.replace(/\s/g, '') ?? '-1');

      const plain = await fetch(`${stand.base}/p/reports.deadlines`);
      expect(plain.status).toBe(200);
      const plainHtml = await plain.text();
      expect(plainHtml).toContain('<form class="page-form" method="get" action="/p/reports.deadlines">');
      expect(plainHtml).toContain('<label for="field-1-2-dueState">Срок исполнения</label>');

      const filtered = await fetch(`${stand.base}/p/reports.deadlines?dueState=overdue`);
      const filteredHtml = await filtered.text();
      expect(filteredHtml).toContain('<option value="overdue" selected>Просроченные</option>');
      expect(contracts(filteredHtml)).toBeLessThan(contracts(plainHtml));

      // Дубликаты параметров: оболочка берёт последнее значение.
      const duplicate = await fetch(
        `${stand.base}/p/reports.deadlines?dueState=all&dueState=overdue`,
      );
      const duplicateHtml = await duplicate.text();
      expect(duplicateHtml).toContain('<option value="overdue" selected>Просроченные</option>');
      expect(contracts(duplicateHtml)).toBe(contracts(filteredHtml));

      const garbage = await fetch(`${stand.base}/p/reports.deadlines?dueState=nope`);
      expect(contracts(await garbage.text())).toBe(contracts(plainHtml));
    } finally {
      await stand.close();
    }
  });

  it('HTTP: multiselect контрагентов — повторяющиеся параметры, отметки и мусор', async () => {
    const stand = await startStand();
    try {
      const contracts = (html: string): number =>
        Number(/contracts: <b>([\d\s]+)<\/b>/.exec(html)?.[1]?.replace(/\s/g, '') ?? '-1');
      /** Строк отчёта напрямую через ядро — эталон для сверки со страницей. */
      const rowsFor = async (filters?: Record<string, unknown>): Promise<number> => {
        const result = await stand.kernel.reports.execute(
          'reports.contracts_deadlines',
          stand.port,
          filters,
        );
        expect(result.ok).toBe(true);
        return result.ok ? result.rows.length : -1;
      };

      const api = await fetch(`${stand.base}/api/pages/reports.deadlines`);
      expect(api.status).toBe(200);
      const body = (await api.json()) as {
        ok: boolean;
        view: { blocks: Array<Record<string, unknown>> };
      };
      const form = body.view.blocks.find((block) => block.kind === 'form') as {
        fields: Array<{ name: string; kind: string; options?: Array<{ value: string; label: string }> }>;
      };
      const field = form.fields.find((item) => item.name === 'counterpartyIds');
      expect(field?.kind).toBe('multiselect');
      const options = field?.options ?? [];
      expect(options.length).toBeGreaterThan(1);

      const plain = await (await fetch(`${stand.base}/p/reports.deadlines`)).text();
      expect(plain).toContain('<legend>Контрагенты</legend>');
      expect(plain).not.toContain('checked>');
      const plainRows = await rowsFor(undefined);
      expect(contracts(plain)).toBe(plainRows);

      // Контрагент, у которого есть договоры: страница сверяется с отчётом,
      // поэтому проверка не проходит «сама по себе» при неприменённом фильтре.
      let first = '';
      let firstRows = 0;
      for (const option of options) {
        const rows = await rowsFor({ counterpartyIds: [option.value] });
        if (rows > 0 && rows < plainRows) {
          first = option.value;
          firstRows = rows;
          break;
        }
      }
      expect(first).not.toBe('');
      const filtered = await (
        await fetch(`${stand.base}/p/reports.deadlines?counterpartyIds=${encodeURIComponent(first)}`)
      ).text();
      expect(filtered).toContain(`name="counterpartyIds" value="${first}" checked>`);
      expect(contracts(filtered)).toBe(firstRows);

      // Повторяющиеся параметры: отмечены оба варианта, дубликат схлопывается.
      const second = options.find((option) => option.value !== first)?.value ?? '';
      const bothRows = await rowsFor({ counterpartyIds: [first, second] });
      const both = await (
        await fetch(
          `${stand.base}/p/reports.deadlines?counterpartyIds=${encodeURIComponent(first)}&counterpartyIds=${encodeURIComponent(second)}&counterpartyIds=${encodeURIComponent(first)}`,
        )
      ).text();
      expect(both).toContain(`name="counterpartyIds" value="${first}" checked>`);
      expect(both).toContain(`name="counterpartyIds" value="${second}" checked>`);
      expect(contracts(both)).toBe(bothRows);

      // Мусорный id отметку не ставит и фильтр не включает.
      const garbage = await (
        await fetch(`${stand.base}/p/reports.deadlines?counterpartyIds=${encodeURIComponent('нет-такого')}`)
      ).text();
      expect(garbage).not.toContain('checked>');
      expect(contracts(garbage)).toBe(plainRows);
    } finally {
      await stand.close();
    }
  });

  it('HTTP: параметры с именами свойств Object.prototype не роняют оболочку', async () => {
    const stand = await startStand();
    try {
      for (const key of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
        const response = await fetch(`${stand.base}/p/sample.sample-page?${key}=1&${key}=2`);
        expect(response.status, key).toBe(200);
      }
      const api = await fetch(`${stand.base}/api/pages/reports.deadlines?toString=1&toString=2`);
      expect(api.status).toBe(200);
      expect((await api.json()) as { ok: boolean }).toMatchObject({ ok: true });
    } finally {
      await stand.close();
    }
  });
});

describe('рендер и разбор фильтров', () => {
  it('CSV экранирует разделители и кавычки', () => {
    const csv = renderCsv({
      ok: true,
      reportId: 'demo',
      title: 'Демо',
      columns: [
        { key: 'a', label: 'Колонка; с точкой с запятой' },
        { key: 'b', label: 'Кавычки' },
      ],
      rows: [{ a: 'значение; с разделителем', b: 'сказал "да"' }],
      generatedAt: 0,
    });
    expect(csv.split('\r\n')[0]).toBe('"Колонка; с точкой с запятой";Кавычки');
    expect(csv).toContain('"значение; с разделителем";"сказал ""да"""');
  });

  it('filters: пусто — без фильтров, мусор — ошибка', () => {
    expect(parseFilters(null)).toEqual({ ok: true, filters: undefined });
    expect(parseFilters('  ')).toEqual({ ok: true, filters: undefined });
    expect(parseFilters('{"a":1}')).toEqual({ ok: true, filters: { a: 1 } });
    expect(parseFilters('[1,2]').ok).toBe(false);
    expect(parseFilters('{').ok).toBe(false);
  });
});
