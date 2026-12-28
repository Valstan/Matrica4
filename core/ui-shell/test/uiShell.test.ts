import { describe, expect, it } from 'vitest';
import type {
  ModuleManifest,
  proposed_PageView,
  proposed_ReportResult,
  proposed_ReportSuccess,
} from '@matrica4/contract';
import {
  buildPageMenuGroups,
  collectPageReports,
  escapeHtml,
  formatCell,
  renderDocument,
  renderPageBody,
  renderPageDocument,
  renderReportResult,
  renderTable,
} from '../src/index.js';

/**
 * Ф1.5: оболочка рендерит декларативные страницы модулей и результаты отчётов.
 */

const REPORT: proposed_ReportSuccess = {
  ok: true,
  reportId: 'demo',
  title: 'Демо-отчёт',
  subtitle: 'Строк: 1',
  columns: [
    { key: 'name', label: 'Имя' },
    { key: 'amount', label: 'Сумма', kind: 'number', align: 'right' },
    { key: 'when', label: 'Дата', kind: 'date' },
  ],
  rows: [{ name: 'Иванов <И.И.>', amount: 1234.5, when: Date.UTC(2026, 11, 24) }],
  totals: { rows: 1, amount: 1234.5 },
  footerNotes: ['Методика: демо.'],
  generatedAt: 0,
};

const VIEW: proposed_PageView = {
  title: 'Сводка',
  subtitle: 'Страница модуля',
  blocks: [
    { kind: 'text', text: 'Первая строка\nВторая строка' },
    {
      kind: 'stats',
      title: 'Показатели',
      items: [
        { label: 'Сотрудников', value: 120 },
        { label: 'Активно', value: true },
        { label: 'Комментарий', value: 'ок' },
      ],
    },
    { kind: 'table', title: 'Таблица', columns: REPORT.columns, rows: REPORT.rows },
    { kind: 'links', title: 'Переходы', items: [{ title: 'Сроки', pageKey: 'reports.deadlines' }] },
    { kind: 'report', reportKey: 'reports.contracts_deadlines', title: 'Сроки договоров' },
  ],
};

describe('html-рендер', () => {
  it('экранирует небезопасные символы', () => {
    expect(escapeHtml('<a href="x">&\'</a>')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
  });

  it('форматирует ячейки: даты по kind, числа с разрядами, null — прочерк', () => {
    expect(formatCell(null, { key: 'a', label: 'A' })).toBe('—');
    expect(formatCell(true, { key: 'a', label: 'A' })).toBe('Да');
    expect(formatCell(1234.5, { key: 'a', label: 'A' })).toContain('1');
    const date = formatCell(Date.UTC(2026, 11, 24), { key: 'a', label: 'A', kind: 'date' });
    expect(date).toContain('2026');
  });

  it('таблица: шапка по подписям колонок, значения экранированы', () => {
    const html = renderTable(REPORT.columns, REPORT.rows);
    expect(html).toContain('<th class="">Имя</th>');
    expect(html).toContain('Иванов &lt;И.И.&gt;');
    expect(html).toContain('<td class="right">');
    expect(renderTable(REPORT.columns, [])).toContain('Нет строк');
  });

  it('результат отчёта: итоги, сноски и ошибка', () => {
    const html = renderReportResult(REPORT);
    expect(html).toContain('Демо-отчёт');
    expect(html).toContain('Строк: 1');
    expect(html).toContain('rows:');
    expect(html).toContain('Методика: демо.');
    expect(renderReportResult({ ok: false, error: 'бум' })).toContain('бум');
    expect(renderReportResult(REPORT, 'Своё название')).toContain('Своё название');
  });

  it('документ: меню, активный пункт и подпись стенда', () => {
    const html = renderDocument({
      documentTitle: 'Матрица 4',
      note: 'Это не релиз',
      groups: [
        { title: 'Отчёты', items: [{ title: 'Список', href: '/r/a', active: true }] },
        { title: 'Пусто', items: [] },
      ],
      body: '<section>тело</section>',
    });
    expect(html).toContain('<h1>Матрица 4</h1>');
    expect(html).toContain('Это не релиз');
    expect(html).toContain('<a href="/r/a" class="active">Список</a>');
    expect(html).not.toContain('Пусто');
  });
});

describe('страницы модулей', () => {
  it('рендерит все виды блоков', () => {
    const reports = new Map<string, proposed_ReportResult>([
      ['reports.contracts_deadlines\u0000null', REPORT],
    ]);
    const html = renderPageBody(VIEW, { reports, pageHref: (key) => `/p/${key}` });
    expect(html).toContain('<h2 class="report">Сводка</h2>');
    expect(html).toContain('Страница модуля');
    expect(html).toContain('Первая строка\nВторая строка');
    expect(html).toContain('<span class="value">120</span>');
    expect(html).toContain('<span class="value">Да</span>');
    expect(html).toContain('<a href="/p/reports.deadlines">Сроки</a>');
    expect(html).toContain('Сроки договоров');
  });

  it('блок отчёта без результата — понятная ошибка, а не падение', () => {
    const html = renderPageBody(VIEW, { reports: new Map(), pageHref: (key) => `/p/${key}` });
    expect(html).toContain('не был исполнен оболочкой');
  });

  it('collectPageReports исполняет отчёты один раз на ключ+фильтры и изолирует падения', async () => {
    const calls: string[] = [];
    const view: proposed_PageView = {
      title: 'Страница',
      blocks: [
        { kind: 'report', reportKey: 'a.one' },
        { kind: 'report', reportKey: 'a.one' },
        { kind: 'report', reportKey: 'a.one', filters: { status: 'active' } },
        { kind: 'report', reportKey: 'a.boom' },
        { kind: 'text', text: 'без отчётов' },
      ],
    };
    const collected = await collectPageReports(view, async (key, filters) => {
      calls.push(`${key}:${JSON.stringify(filters ?? null)}`);
      if (key === 'a.boom') throw new Error('бум');
      return REPORT;
    });
    expect(calls).toEqual(['a.one:null', 'a.one:{"status":"active"}', 'a.boom:null']);
    expect(collected.size).toBe(3);
    const boom = [...collected.values()].at(-1);
    expect(boom).toMatchObject({ ok: false });
  });

  it('меню: сначала пункты меню по order, затем страницы без пункта', () => {
    const manifests: ModuleManifest[] = [
      {
        name: 'reports',
        version: '0.1.0',
        title: 'Отчёты',
        coreApi: '0.3.0',
        entry: 'dist/index.js',
        contributes: {
          menu: [
            { id: 'b', title: 'Второй', pageId: 'second', order: 20 },
            { id: 'a', title: 'Первый', pageId: 'first', order: 10 },
          ],
          pages: [
            { id: 'first', title: 'Первая страница', entry: 'dist/pages/first.js' },
            { id: 'second', title: 'Вторая страница', entry: 'dist/pages/second.js' },
            { id: 'orphan', title: 'Сирота', entry: 'dist/pages/orphan.js' },
          ],
        },
      },
      { name: 'empty', version: '0.1.0', title: 'Пустой', coreApi: '0.3.0', entry: 'dist/index.js' },
    ];
    const groups = buildPageMenuGroups({
      manifests,
      pageHref: (key) => `/p/${key}`,
      activeKey: 'reports.second',
    });
    expect(groups).toHaveLength(1);
    expect(groups[0]?.title).toBe('Отчёты');
    expect(groups[0]?.items.map((item) => item.title)).toEqual(['Первый', 'Второй', 'Сирота']);
    expect(groups[0]?.items[1]).toEqual({ title: 'Второй', href: '/p/reports.second', active: true });
  });

  it('документ страницы собирает меню и тело', () => {
    const html = renderPageDocument(VIEW, {
      reports: new Map(),
      pageHref: (key) => `/p/${key}`,
      documentTitle: 'Матрица 4 — стенд',
      note: 'Локальный стенд',
      groups: [{ title: 'Отчёты', items: [{ title: 'Сводка', href: '/p/reports.overview', active: true }] }],
    });
    expect(html).toContain('Локальный стенд');
    expect(html).toContain('<section>');
    expect(html).toContain('Сводка');
  });
});

describe('форма ввода параметров страницы', () => {
  const FORM_VIEW: proposed_PageView = {
    title: 'Фильтры',
    blocks: [
      {
        kind: 'form',
        title: 'Параметры',
        fields: [
          { name: 'q', label: 'Поиск <по номеру>', kind: 'text', hint: 'Часть номера' },
          { name: 'startMs', label: 'Дата с', kind: 'date' },
          { name: 'limit', label: 'Строк', kind: 'number' },
          {
            name: 'dueState',
            label: 'Срок',
            kind: 'select',
            options: [
              { value: 'all', label: 'Все' },
              { value: 'overdue', label: 'Просроченные' },
            ],
          },
          { name: 'flag', label: 'Только активные', kind: 'checkbox' },
        ],
      },
    ],
  };

  const base = { reports: new Map<string, proposed_ReportResult>(), pageHref: (key: string) => `/p/${key}` };

  it('рисует поля и подписи, значения берёт из параметров адреса', () => {
    const html = renderPageBody(FORM_VIEW, {
      ...base,
      params: { q: 'Д-1', startMs: '2026-12-01', limit: '50', dueState: 'overdue', flag: 'true' },
      formAction: '/p/reports.deadlines',
    });
    expect(html).toContain('<form class="page-form" method="get" action="/p/reports.deadlines">');
    expect(html).toContain('<label for="field-0-0-q">Поиск &lt;по номеру&gt;</label>');
    expect(html).toContain('<small class="hint">Часть номера</small>');
    expect(html).toContain('<input type="text" id="field-0-0-q" name="q" value="Д-1">');
    expect(html).toContain('<input type="date" id="field-0-1-startMs" name="startMs" value="2026-12-01">');
    expect(html).toContain('<input type="number" id="field-0-2-limit" name="limit" value="50">');
    expect(html).toContain('<option value="overdue" selected>Просроченные</option>');
    expect(html).toContain('<input type="checkbox" id="field-0-4-flag" name="flag" value="true" checked>');
    expect(html).toContain('>Построить<');
    expect(html).toContain('<a class="button ghost" href="/p/reports.deadlines">Сбросить</a>');
  });

  it('значение обрезается так же, как при приведении к фильтру', () => {
    const html = renderPageBody(FORM_VIEW, {
      ...base,
      params: { q: '  Д-1  ', dueState: ' overdue ' },
    });
    expect(html).toContain('value="Д-1"');
    expect(html).toContain('<option value="overdue" selected>Просроченные</option>');
  });

  it('у полей двух форм на одной странице разные id', () => {
    const twoForms: proposed_PageView = {
      title: 'Две формы',
      blocks: [
        { kind: 'form', fields: [{ name: 'q', label: 'Первая', kind: 'text' }] },
        { kind: 'text', text: 'между формами' },
        { kind: 'form', fields: [{ name: 'q', label: 'Вторая', kind: 'text' }] },
      ],
    };
    const html = renderPageBody(twoForms, base);
    expect(html).toContain('<label for="field-0-0-q">Первая</label>');
    expect(html).toContain('<label for="field-2-0-q">Вторая</label>');
  });

  it('без параметров форма пустая: флажок снят, у select выбрано «не задано»', () => {
    const html = renderPageBody(FORM_VIEW, { ...base, params: {} });
    expect(html).toContain('<option value="">— не задано —</option>');
    expect(html).not.toContain(' checked>');
    expect(html).toContain('<input type="hidden" name="flag" value="false">');
  });

  it('значения из адреса экранируются', () => {
    const html = renderPageBody(FORM_VIEW, { ...base, params: { q: '"><script>alert(1)</script>' } });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&quot;&gt;&lt;script&gt;');
  });

  it('без formAction форма отправляется на текущий адрес, кнопки «Сбросить» нет', () => {
    const html = renderPageBody(FORM_VIEW, base);
    expect(html).toContain('<form class="page-form" method="get">');
    expect(html).not.toContain('Сбросить');
  });

  it('поля одной формы со схожими именами получают разные id', () => {
    const view: proposed_PageView = {
      title: 'Фильтры',
      blocks: [
        {
          kind: 'form',
          fields: [
            { name: 'a.b', label: 'Первое', kind: 'text' },
            { name: 'a b', label: 'Второе', kind: 'text' },
          ],
        },
      ],
    };
    const html = renderPageBody(view, base);
    // Имена после санитизации совпадают (`a_b`), различает индекс поля.
    expect(html).toContain('<label for="field-0-0-a_b">Первое</label>');
    expect(html).toContain('<label for="field-0-1-a_b">Второе</label>');
  });
});

describe('multiselect в форме страницы', () => {
  const MULTI_VIEW: proposed_PageView = {
    title: 'Фильтры',
    blocks: [
      {
        kind: 'form',
        fields: [
          {
            name: 'ids',
            label: 'Контрагенты <все>',
            kind: 'multiselect',
            hint: 'Без отметок — все контрагенты',
            options: [
              { value: 'a', label: 'Альфа' },
              { value: 'b', label: 'Бета' },
            ],
          },
        ],
      },
    ],
  };

  const base = { reports: new Map<string, proposed_ReportResult>(), pageHref: (key: string) => `/p/${key}` };

  it('рисует группу флажков с легендой и отметками из параметров адреса', () => {
    const html = renderPageBody(MULTI_VIEW, {
      ...base,
      params: { ids: ['b', 'мусор'] },
      formAction: '/p/reports.deadlines',
    });
    expect(html).toContain('<fieldset>');
    expect(html).toContain('<legend>Контрагенты &lt;все&gt;</legend>');
    expect(html).toContain('<input type="checkbox" id="field-0-0-ids-0" name="ids" value="a">');
    expect(html).toContain('<input type="checkbox" id="field-0-0-ids-1" name="ids" value="b" checked>');
    expect(html).toContain('<label for="field-0-0-ids-1">Бета</label>');
    expect(html).toContain('<small class="hint">Без отметок — все контрагенты</small>');
    // Подпись группы — легенда; одиночной подписи поля у группы нет.
    expect(html).not.toContain('<label for="field-0-0-ids">');
  });

  it('одиночный параметр-строка тоже отмечает вариант', () => {
    const html = renderPageBody(MULTI_VIEW, { ...base, params: { ids: 'a' } });
    expect(html).toContain('name="ids" value="a" checked>');
    expect(html).toContain('name="ids" value="b">');
  });

  it('значения и подписи вариантов экранируются', () => {
    const view: proposed_PageView = {
      title: 'Фильтры',
      blocks: [
        {
          kind: 'form',
          fields: [
            {
              name: 'ids',
              label: 'Контрагенты',
              kind: 'multiselect',
              options: [{ value: '"><script>alert(1)</script>', label: '<b>Альфа</b>' }],
            },
          ],
        },
      ],
    };
    const html = renderPageBody(view, { ...base, params: { ids: ['"><script>alert(1)</script>'] } });
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<b>Альфа</b>');
    expect(html).toContain('&lt;b&gt;Альфа&lt;/b&gt;');
  });

  it('пустой список вариантов не роняет рендер', () => {
    const view: proposed_PageView = {
      title: 'Фильтры',
      blocks: [
        { kind: 'form', fields: [{ name: 'ids', label: 'Контрагенты', kind: 'multiselect', options: [] }] },
      ],
    };
    expect(renderPageBody(view, base)).toContain('Нет вариантов');
  });

  it('повторяющийся параметр обычного поля: в форме остаётся последнее значение', () => {
    const view: proposed_PageView = {
      title: 'Фильтры',
      blocks: [
        {
          kind: 'form',
          fields: [
            { name: 'q', label: 'Поиск', kind: 'text' },
            { name: 'flag', label: 'Флажок', kind: 'checkbox' },
          ],
        },
      ],
    };
    const html = renderPageBody(view, { ...base, params: { q: ['первое', 'второе'], flag: ['false', 'true'] } });
    expect(html).toContain('<input type="text" id="field-0-0-q" name="q" value="второе">');
    expect(html).toContain('name="flag" value="true" checked>');
  });
});
