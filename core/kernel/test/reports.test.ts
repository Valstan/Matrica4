import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Kernel } from '../src/kernel.js';

/**
 * Ф1: ядро загружает `contributes.reports`, отдаёт реестр через
 * `ctx.proposed_reports` и изолирует падения билдеров/entry.
 */

function makeStand() {
  const base = mkdtempSync(join(tmpdir(), 'm4-reports-'));
  const modulesDir = join(base, 'modules');
  const stateDir = join(base, 'state');
  mkdirSync(modulesDir, { recursive: true });
  mkdirSync(stateDir, { recursive: true });
  return { base, modulesDir, stateDir };
}

function writeModule(
  modulesDir: string,
  name: string,
  entryCode: string,
  manifestPatch: Record<string, unknown> = {},
  files: Record<string, string> = {},
) {
  const dir = join(modulesDir, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'manifest.json'),
    JSON.stringify({ name, version: '0.1.0', title: name, coreApi: '0.2.0', entry: 'index.mjs', ...manifestPatch }),
  );
  writeFileSync(join(dir, 'index.mjs'), entryCode);
  for (const [rel, content] of Object.entries(files)) {
    writeFileSync(join(dir, rel), content);
  }
  return dir;
}

const OK_ENTRY = 'export default () => ({ health: () => ({ status: "ok" }) });';

const stands: string[] = [];
afterEach(() => {
  for (const dir of stands.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('proposed_reports: загрузка вкладов и исполнение', () => {
  it('ядро грузит entry отчёта и отдаёт реестр через ctx.proposed_reports', async () => {
    const { base, modulesDir, stateDir } = makeStand();
    stands.push(base);
    writeModule(
      modulesDir,
      'demo',
      `export default async (ctx) => {
        const list = ctx.proposed_reports?.list() ?? [];
        const result = await ctx.proposed_reports?.execute('demo.hello', {
          async listEntities(type) {
            return [{ id: '1', typeCode: type, attrs: { title: 'Мир' } }];
          },
          async listRows() { return []; },
        });
        ctx.events.publish('demo.out', { list, result });
        return {};
      };`,
      {
        contributes: {
          reports: [{ id: 'hello', title: 'Привет', entry: 'report.mjs' }],
        },
      },
      {
        'report.mjs': `export default async (data) => {
          const entities = await data.listEntities('thing');
          return {
            ok: true,
            reportId: 'hello',
            title: 'Привет',
            columns: [{ key: 'name', label: 'Имя' }],
            rows: [{ name: entities[0]?.attrs?.title ?? '' }],
            generatedAt: 1,
          };
        };`,
      },
    );
    const kernel = new Kernel({ modulesDir, stateDir, log: () => {} });
    let received: { list: unknown[]; result: unknown } | undefined;
    kernel.events.subscribe('demo.out', (payload) => {
      received = payload as { list: unknown[]; result: unknown };
    });
    const report = await kernel.start();
    expect(report[0]?.state).toBe('active');
    expect(received?.list).toEqual([
      { key: 'demo.hello', module: 'demo', reportId: 'hello', title: 'Привет' },
    ]);
    expect(received?.result).toMatchObject({
      ok: true,
      reportId: 'hello',
      rows: [{ name: 'Мир' }],
    });
    expect(kernel.report()[0]?.state).toBe('active');
    await kernel.stop();
  });

  it('entry без default-функции builder валит активацию модуля, соседи живы', async () => {
    const { base, modulesDir, stateDir } = makeStand();
    stands.push(base);
    writeModule(
      modulesDir,
      'broken-report',
      OK_ENTRY,
      { contributes: { reports: [{ id: 'bad', title: 'Плохой', entry: 'report.mjs' }] } },
      { 'report.mjs': 'export const notDefault = 42;' },
    );
    writeModule(modulesDir, 'good', OK_ENTRY);
    const kernel = new Kernel({ modulesDir, stateDir, log: () => {} });
    const report = await kernel.start();
    const byName = Object.fromEntries(report.map((r) => [r.name, r]));
    expect(byName['broken-report']?.state).toBe('failed');
    expect(byName['broken-report']?.reason).toContain('default-функцию');
    expect(byName.good?.state).toBe('active');
    await kernel.stop();
  });

  it('упавший билдер возвращает ok:false и не роняет ядро', async () => {
    const { base, modulesDir, stateDir } = makeStand();
    stands.push(base);
    writeModule(
      modulesDir,
      'demo',
      `export default async (ctx) => {
        const result = await ctx.proposed_reports?.execute('demo.boom', {
          async listEntities() { return []; },
          async listRows() { return []; },
        });
        ctx.events.publish('demo.boom-result', result);
        return {};
      };`,
      { contributes: { reports: [{ id: 'boom', title: 'Бум', entry: 'boom.mjs' }] } },
      { 'boom.mjs': `export default () => { throw new Error('бум'); };` },
    );
    const kernel = new Kernel({ modulesDir, stateDir, log: () => {} });
    let result: unknown;
    kernel.events.subscribe('demo.boom-result', (payload) => {
      result = payload;
    });
    expect((await kernel.start())[0]?.state).toBe('active');
    expect(result).toMatchObject({ ok: false });
    expect((result as { error?: string }).error).toContain('бум');
    await kernel.stop();
  });

  it('отсутствующий файл entry отчёта валит активацию модуля', async () => {
    const { base, modulesDir, stateDir } = makeStand();
    stands.push(base);
    writeModule(modulesDir, 'missing', OK_ENTRY, {
      contributes: { reports: [{ id: 'gone', title: 'Нет', entry: 'nope.mjs' }] },
    });
    const kernel = new Kernel({ modulesDir, stateDir, log: () => {} });
    const report = await kernel.start();
    expect(report[0]?.state).toBe('failed');
    expect(report[0]?.reason).toContain('не найден');
    await kernel.stop();
  });

  it('reports[].entry с path traversal отвергается манифестом', async () => {
    const { base, modulesDir, stateDir } = makeStand();
    stands.push(base);
    writeModule(modulesDir, 'sneaky', OK_ENTRY, {
      contributes: { reports: [{ id: 'evil', title: 'Выход', entry: '../outside.mjs' }] },
    });
    const kernel = new Kernel({ modulesDir, stateDir, log: () => {} });
    const report = await kernel.start();
    const sneaky = report.find((r) => r.name === 'sneaky' || r.name.includes('sneaky'));
    expect(sneaky?.state).toBe('skipped');
    expect(sneaky?.reason).toContain('внутри каталога модуля');
    await kernel.stop();
  });

  it('отчёты исчезают из реестра после stop', async () => {
    const { base, modulesDir, stateDir } = makeStand();
    stands.push(base);
    writeModule(
      modulesDir,
      'demo',
      `export default async (ctx) => {
        ctx.events.publish('demo.first-list', ctx.proposed_reports?.list() ?? []);
        return {};
      };`,
      { contributes: { reports: [{ id: 'r', title: 'Р', entry: 'r.mjs' }] } },
      { 'r.mjs': `export default () => ({ ok: false, error: 'x' });` },
    );
    const kernel = new Kernel({ modulesDir, stateDir, log: () => {} });
    let firstList: unknown[] = [];
    kernel.events.subscribe('demo.first-list', (payload) => {
      firstList = payload as unknown[];
    });
    await kernel.start();
    expect(firstList).toHaveLength(1);
    await kernel.stop();
    // Повторный start: реестр пересобран, вклады снова на месте (не задублированы).
    let secondList: unknown[] = [];
    kernel.events.subscribe('demo.first-list', (payload) => {
      secondList = payload as unknown[];
    });
    await kernel.start();
    expect(secondList).toHaveLength(1);
    await kernel.stop();
  });

  it('оболочка получает тот же реестр через kernel.reports (аддитивно)', async () => {
    const { base, modulesDir, stateDir } = makeStand();
    stands.push(base);
    writeModule(
      modulesDir,
      'demo',
      OK_ENTRY,
      { contributes: { reports: [{ id: 'hello', title: 'Привет', entry: 'report.mjs' }] } },
      {
        'report.mjs': `export default async (data) => {
          const entities = await data.listEntities('thing');
          return {
            ok: true,
            reportId: 'hello',
            title: 'Привет',
            columns: [{ key: 'name', label: 'Имя' }],
            rows: [{ name: entities[0]?.attrs?.title ?? '' }],
            generatedAt: 1,
          };
        };`,
      },
    );
    const kernel = new Kernel({ modulesDir, stateDir, log: () => {} });
    await kernel.start();

    expect(kernel.reports.list().map((item) => item.key)).toEqual(['demo.hello']);
    expect(kernel.reports.has('demo.hello')).toBe(true);
    expect(kernel.reports.has('demo.nope')).toBe(false);

    const result = await kernel.reports.execute('demo.hello', {
      async listEntities(type) {
        return [{ id: '1', typeCode: type, attrs: { title: 'Мир' } }];
      },
      async listRows() {
        return [];
      },
    });
    expect(result).toMatchObject({ ok: true, rows: [{ name: 'Мир' }] });

    const missing = await kernel.reports.execute('demo.nope', {
      async listEntities() {
        return [];
      },
      async listRows() {
        return [];
      },
    });
    expect(missing).toMatchObject({ ok: false });

    await kernel.stop();
    expect(kernel.reports.list()).toEqual([]);
  });
});
