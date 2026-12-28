import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Kernel } from '../src/kernel.js';

/**
 * Ф1.5: ядро загружает `contributes.pages`, отдаёт реестр через
 * `ctx.proposed_pages` / `kernel.pages`, изолирует падения провайдеров
 * и проверяет форму возвращённого описания страницы.
 */

function makeStand() {
  const base = mkdtempSync(join(tmpdir(), 'm4-pages-'));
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
    JSON.stringify({ name, version: '0.1.0', title: name, coreApi: '0.3.0', entry: 'index.mjs', ...manifestPatch }),
  );
  writeFileSync(join(dir, 'index.mjs'), entryCode);
  for (const [rel, content] of Object.entries(files)) {
    writeFileSync(join(dir, rel), content);
  }
  return dir;
}

const OK_ENTRY = 'export default () => ({ health: () => ({ status: "ok" }) });';

const DATA_PORT = `{
  async listEntities(type) { return [{ id: '1', typeCode: type, attrs: { title: 'Мир' } }]; },
  async listRows() { return []; },
}`;

const stands: string[] = [];
afterEach(() => {
  for (const dir of stands.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('proposed_pages: загрузка вкладов и исполнение', () => {
  it('ядро грузит entry страницы и отдаёт реестр через ctx.proposed_pages и kernel.pages', async () => {
    const { base, modulesDir, stateDir } = makeStand();
    stands.push(base);
    writeModule(
      modulesDir,
      'demo',
      `export default async (ctx) => {
        const list = ctx.proposed_pages?.list() ?? [];
        const result = await ctx.proposed_pages?.execute('demo.hello', {
          data: ${DATA_PORT},
          params: { q: '1' },
        });
        ctx.events.publish('demo.out', { list, result });
        return {};
      };`,
      { contributes: { pages: [{ id: 'hello', title: 'Привет', entry: 'page.mjs' }] } },
      {
        'page.mjs': `export default async (ctx) => ({
          title: 'Привет',
          subtitle: 'параметр: ' + (ctx.params.q ?? 'нет'),
          blocks: [
            { kind: 'text', text: 'Мир' },
            { kind: 'report', reportKey: 'demo.any' },
          ],
        });`,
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
      { key: 'demo.hello', module: 'demo', pageId: 'hello', title: 'Привет' },
    ]);
    expect(received?.result).toMatchObject({
      ok: true,
      view: { title: 'Привет', subtitle: 'параметр: 1' },
    });

    expect(kernel.pages.list().map((item) => item.key)).toEqual(['demo.hello']);
    expect(kernel.pages.has('demo.hello')).toBe(true);
    expect(kernel.pages.has('demo.nope')).toBe(false);
    const missing = await kernel.pages.execute('demo.nope', {
      data: { async listEntities() { return []; }, async listRows() { return []; } },
      params: {},
    });
    expect(missing).toMatchObject({ ok: false });
    await kernel.stop();
  });

  it('entry без default-функции провайдера валит активацию модуля, соседи живы', async () => {
    const { base, modulesDir, stateDir } = makeStand();
    stands.push(base);
    writeModule(
      modulesDir,
      'broken-page',
      OK_ENTRY,
      { contributes: { pages: [{ id: 'bad', title: 'Плохая', entry: 'page.mjs' }] } },
      { 'page.mjs': 'export const notDefault = 42;' },
    );
    writeModule(modulesDir, 'good', OK_ENTRY);
    const kernel = new Kernel({ modulesDir, stateDir, log: () => {} });
    const report = await kernel.start();
    const byName = Object.fromEntries(report.map((r) => [r.name, r]));
    expect(byName['broken-page']?.state).toBe('failed');
    expect(byName['broken-page']?.reason).toContain('default-функцию провайдера');
    expect(byName.good?.state).toBe('active');
    expect(kernel.pages.list()).toEqual([]);
    await kernel.stop();
  });

  it('упавший провайдер возвращает ok:false и не роняет ядро', async () => {
    const { base, modulesDir, stateDir } = makeStand();
    stands.push(base);
    writeModule(
      modulesDir,
      'demo',
      OK_ENTRY,
      { contributes: { pages: [{ id: 'boom', title: 'Бум', entry: 'boom.mjs' }] } },
      { 'boom.mjs': `export default () => { throw new Error('бум'); };` },
    );
    const kernel = new Kernel({ modulesDir, stateDir, log: () => {} });
    expect((await kernel.start())[0]?.state).toBe('active');
    const result = await kernel.pages.execute('demo.boom', {
      data: { async listEntities() { return []; }, async listRows() { return []; } },
      params: {},
    });
    expect(result).toMatchObject({ ok: false });
    expect((result as { error?: string }).error).toContain('бум');
    await kernel.stop();
  });

  it('страница с кривой формой описания возвращает ok:false', async () => {
    const { base, modulesDir, stateDir } = makeStand();
    stands.push(base);
    writeModule(
      modulesDir,
      'demo',
      OK_ENTRY,
      {
        contributes: {
          pages: [
            { id: 'no-title', title: 'Без заголовка', entry: 'noTitle.mjs' },
            { id: 'bad-block', title: 'Плохой блок', entry: 'badBlock.mjs' },
            { id: 'bad-form', title: 'Кривая форма', entry: 'badForm.mjs' },
            { id: 'bad-field', title: 'Кривое поле', entry: 'badField.mjs' },
            { id: 'not-object', title: 'Не объект', entry: 'notObject.mjs' },
          ],
        },
      },
      {
        'noTitle.mjs': `export default () => ({ blocks: [] });`,
        'badBlock.mjs': `export default () => ({ title: 'X', blocks: [{ kind: 'iframe' }] });`,
        'badForm.mjs': `export default () => ({ title: 'X', blocks: [{ kind: 'form', title: 'Ф' }] });`,
        'badField.mjs': `export default () => ({ title: 'X', blocks: [{ kind: 'form', fields: [{ name: 'q' }] }] });`,
        'notObject.mjs': `export default () => 'строка';`,
      },
    );
    const kernel = new Kernel({ modulesDir, stateDir, log: () => {} });
    expect((await kernel.start())[0]?.state).toBe('active');
    const port = { async listEntities() { return []; }, async listRows() { return []; } };
    expect(await kernel.pages.execute('demo.no-title', { data: port, params: {} })).toMatchObject({
      ok: false,
      error: expect.stringContaining('title'),
    });
    expect(await kernel.pages.execute('demo.bad-block', { data: port, params: {} })).toMatchObject({
      ok: false,
      error: expect.stringContaining('неизвестный вид блока'),
    });
    expect(await kernel.pages.execute('demo.bad-form', { data: port, params: {} })).toMatchObject({
      ok: false,
      error: expect.stringContaining('без массива fields'),
    });
    expect(await kernel.pages.execute('demo.bad-field', { data: port, params: {} })).toMatchObject({
      ok: false,
      error: expect.stringContaining('некорректное поле формы'),
    });
    expect(await kernel.pages.execute('demo.not-object', { data: port, params: {} })).toMatchObject({
      ok: false,
      error: expect.stringContaining('не объект'),
    });
    await kernel.stop();
  });

  it('блок формы ввода принимается ядром как известный вид', async () => {
    const { base, modulesDir, stateDir } = makeStand();
    stands.push(base);
    writeModule(
      modulesDir,
      'demo',
      OK_ENTRY,
      { contributes: { pages: [{ id: 'filters', title: 'Фильтры', entry: 'filters.mjs' }] } },
      {
        'filters.mjs': `export default (ctx) => ({
          title: 'Фильтры',
          blocks: [
            { kind: 'form', title: 'Параметры', fields: [{ name: 'q', label: 'Поиск', kind: 'text' }] },
          ],
        });`,
      },
    );
    const kernel = new Kernel({ modulesDir, stateDir, log: () => {} });
    expect((await kernel.start())[0]?.state).toBe('active');
    const port = { async listEntities() { return []; }, async listRows() { return []; } };
    const result = await kernel.pages.execute('demo.filters', { data: port, params: { q: '1' } });
    expect(result).toMatchObject({ ok: true, view: { title: 'Фильтры' } });
    await kernel.stop();
  });

  it('multiselect: ядро принимает поле и проверяет список вариантов', async () => {
    const { base, modulesDir, stateDir } = makeStand();
    stands.push(base);
    writeModule(
      modulesDir,
      'demo',
      OK_ENTRY,
      {
        contributes: {
          pages: [
            { id: 'ok', title: 'Ок', entry: 'ok.mjs' },
            { id: 'empty', title: 'Пустой список', entry: 'empty.mjs' },
            { id: 'no-options', title: 'Без вариантов', entry: 'noOptions.mjs' },
            { id: 'bad-option', title: 'Кривой вариант', entry: 'badOption.mjs' },
            { id: 'duplicate', title: 'Дубликат', entry: 'duplicate.mjs' },
            { id: 'blank-value', title: 'Пустое значение', entry: 'blankValue.mjs' },
            { id: 'padded-value', title: 'Значение с пробелами', entry: 'paddedValue.mjs' },
            { id: 'bad-initial', title: 'Кривой initial', entry: 'badInitial.mjs' },
            { id: 'ok-initial', title: 'Начальные значения', entry: 'okInitial.mjs' },
          ],
        },
      },
      {
        'ok.mjs': `export default () => ({
          title: 'Ок',
          blocks: [
            { kind: 'form', fields: [{ name: 'ids', label: 'Контрагенты', kind: 'multiselect', options: [{ value: 'a', label: 'А' }] }] },
          ],
        });`,
        'empty.mjs': `export default () => ({
          title: 'Пустой список',
          blocks: [{ kind: 'form', fields: [{ name: 'ids', label: 'Контрагенты', kind: 'multiselect', options: [] }] }],
        });`,
        'noOptions.mjs': `export default () => ({
          title: 'Без вариантов',
          blocks: [{ kind: 'form', fields: [{ name: 'ids', label: 'Контрагенты', kind: 'multiselect' }] }],
        });`,
        'badOption.mjs': `export default () => ({
          title: 'Кривой вариант',
          blocks: [{ kind: 'form', fields: [{ name: 'ids', label: 'Контрагенты', kind: 'multiselect', options: [{ value: 'a' }] }] }],
        });`,
        'duplicate.mjs': `export default () => ({
          title: 'Дубликат',
          blocks: [{ kind: 'form', fields: [{ name: 'ids', label: 'Контрагенты', kind: 'multiselect', options: [{ value: 'a', label: 'А' }, { value: 'a', label: 'Б' }] }] }],
        });`,
        'blankValue.mjs': `export default () => ({
          title: 'Пустое значение',
          blocks: [{ kind: 'form', fields: [{ name: 'ids', label: 'Контрагенты', kind: 'multiselect', options: [{ value: '', label: 'А' }] }] }],
        });`,
        'paddedValue.mjs': `export default () => ({
          title: 'Значение с пробелами',
          blocks: [{ kind: 'form', fields: [{ name: 'ids', label: 'Контрагенты', kind: 'multiselect', options: [{ value: ' a ', label: 'А' }] }] }],
        });`,
        'badInitial.mjs': `export default () => ({
          title: 'Кривой initial',
          blocks: [{ kind: 'form', fields: [{ name: 'q', label: 'Поиск', kind: 'text', initial: 42 }] }],
        });`,
        'okInitial.mjs': `export default () => ({
          title: 'Начальные значения',
          blocks: [{ kind: 'form', fields: [{ name: 'q', label: 'Поиск', kind: 'text', initial: 'Д-1' }, { name: 'ids', label: 'Контрагенты', kind: 'multiselect', options: [{ value: 'a', label: 'А' }], initial: ['a'] }] }],
        });`,
      },
    );
    const kernel = new Kernel({ modulesDir, stateDir, log: () => {} });
    expect((await kernel.start())[0]?.state).toBe('active');
    const port = { async listEntities() { return []; }, async listRows() { return []; } };
    expect(await kernel.pages.execute('demo.ok', { data: port, params: {} })).toMatchObject({ ok: true });
    // Пустой справочник — законное состояние: поле рисуется без вариантов.
    expect(await kernel.pages.execute('demo.empty', { data: port, params: {} })).toMatchObject({ ok: true });
    expect(await kernel.pages.execute('demo.no-options', { data: port, params: {} })).toMatchObject({
      ok: false,
      error: expect.stringContaining('multiselect без массива options'),
    });
    expect(await kernel.pages.execute('demo.bad-option', { data: port, params: {} })).toMatchObject({
      ok: false,
      error: expect.stringContaining('options[0]'),
    });
    expect(await kernel.pages.execute('demo.duplicate', { data: port, params: {} })).toMatchObject({
      ok: false,
      error: expect.stringContaining('дубликат значения'),
    });
    // Значение варианта обрезается контрактом и оболочкой: пустое или с
    // пробелами по краям значение отметить нельзя — такое поле ядро не пускает.
    expect(await kernel.pages.execute('demo.blank-value', { data: port, params: {} })).toMatchObject({
      ok: false,
      error: expect.stringContaining('value пустое или с пробелами'),
    });
    expect(await kernel.pages.execute('demo.padded-value', { data: port, params: {} })).toMatchObject({
      ok: false,
      error: expect.stringContaining('value пустое или с пробелами'),
    });
    // `initial` читается как строка или массив строк — иначе упал бы рендер.
    expect(await kernel.pages.execute('demo.bad-initial', { data: port, params: {} })).toMatchObject({
      ok: false,
      error: expect.stringContaining('initial — строка или массив строк'),
    });
    expect(await kernel.pages.execute('demo.ok-initial', { data: port, params: {} })).toMatchObject({ ok: true });
    await kernel.stop();
  });

  it('отсутствующий файл entry страницы валит активацию модуля', async () => {
    const { base, modulesDir, stateDir } = makeStand();
    stands.push(base);
    writeModule(modulesDir, 'missing', OK_ENTRY, {
      contributes: { pages: [{ id: 'gone', title: 'Нет', entry: 'nope.mjs' }] },
    });
    const kernel = new Kernel({ modulesDir, stateDir, log: () => {} });
    const report = await kernel.start();
    expect(report[0]?.state).toBe('failed');
    expect(report[0]?.reason).toContain('не найден');
    await kernel.stop();
  });

  it('pages[].entry с path traversal отвергается манифестом', async () => {
    const { base, modulesDir, stateDir } = makeStand();
    stands.push(base);
    writeModule(modulesDir, 'sneaky', OK_ENTRY, {
      contributes: { pages: [{ id: 'evil', title: 'Выход', entry: '../outside.mjs' }] },
    });
    const kernel = new Kernel({ modulesDir, stateDir, log: () => {} });
    const report = await kernel.start();
    const sneaky = report.find((r) => r.name === 'sneaky' || r.name.includes('sneaky'));
    expect(sneaky?.state).toBe('skipped');
    expect(sneaky?.reason).toContain('внутри каталога модуля');
    await kernel.stop();
  });

  it('страницы исчезают из реестра после stop и не дублируются при повторном start', async () => {
    const { base, modulesDir, stateDir } = makeStand();
    stands.push(base);
    writeModule(
      modulesDir,
      'demo',
      OK_ENTRY,
      { contributes: { pages: [{ id: 'p', title: 'П', entry: 'p.mjs' }] } },
      { 'p.mjs': `export default () => ({ title: 'П', blocks: [] });` },
    );
    const kernel = new Kernel({ modulesDir, stateDir, log: () => {} });
    await kernel.start();
    expect(kernel.pages.list()).toHaveLength(1);
    await kernel.stop();
    expect(kernel.pages.list()).toEqual([]);
    await kernel.start();
    expect(kernel.pages.list()).toHaveLength(1);
    await kernel.stop();
  });

  it('activeManifests отдаёт манифесты только активных модулей', async () => {
    const { base, modulesDir, stateDir } = makeStand();
    stands.push(base);
    writeModule(modulesDir, 'good', OK_ENTRY, {
      contributes: { menu: [{ id: 'm', title: 'Меню', pageId: 'p' }] },
    });
    writeModule(modulesDir, 'bad', 'export default () => { throw new Error("нет"); };');
    const kernel = new Kernel({ modulesDir, stateDir, log: () => {} });
    await kernel.start();
    const manifests = kernel.activeManifests();
    expect(manifests.map((m) => m.name)).toEqual(['good']);
    expect(manifests[0]?.contributes?.menu?.[0]?.title).toBe('Меню');
    expect(Object.isFrozen(manifests)).toBe(true);
    expect(Object.isFrozen(manifests[0])).toBe(true);
    await kernel.stop();
    expect(kernel.activeManifests()).toEqual([]);
  });
});
