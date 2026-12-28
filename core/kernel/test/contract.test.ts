import { describe, expect, it } from 'vitest';
import {
  compareCoreVersions,
  proposed_pageFieldValue,
  proposed_pageFormFilters,
  validateManifest,
  type proposed_PageField,
} from '@matrica4/contract';

describe('compareCoreVersions', () => {
  it('сравнивает по числам, не по строкам', () => {
    expect(compareCoreVersions('0.9.0', '0.10.0')).toBe(-1);
    expect(compareCoreVersions('1.0.0', '1.0.0')).toBe(0);
    expect(compareCoreVersions('2.0.0', '1.99.99')).toBe(1);
  });
});

describe('validateManifest', () => {
  const valid = {
    name: 'demo',
    version: '1.0.0',
    title: 'Демо',
    coreApi: '0.1.0',
    entry: 'dist/index.js',
  };

  it('принимает минимальный валидный манифест', () => {
    expect(validateManifest(valid)).toEqual({ ok: true, errors: [] });
  });

  it('отвергает не-объект и собирает ошибки по полям', () => {
    expect(validateManifest(null).ok).toBe(false);
    const res = validateManifest({ name: 'Bad Name', version: 'x' });
    expect(res.ok).toBe(false);
    expect(res.errors.join('\n')).toMatch(/name:/);
    expect(res.errors.join('\n')).toMatch(/version:/);
    expect(res.errors.join('\n')).toMatch(/title:/);
    expect(res.errors.join('\n')).toMatch(/coreApi:/);
    expect(res.errors.join('\n')).toMatch(/entry:/);
  });

  it('таблицы модуля обязаны носить префикс модуля', () => {
    const res = validateManifest({
      ...valid,
      name: 'my-mod',
      contributes: { tables: [{ name: 'other_notes' }] },
    });
    expect(res.ok).toBe(false);
    expect(res.errors[0]).toContain('my_mod_');
  });

  it('proposedApis требует префикс proposed_', () => {
    const res = validateManifest({ ...valid, proposedApis: ['experimental_x'] });
    expect(res.ok).toBe(false);
  });

  it('меню/страницы/джобы проверяются по полям', () => {
    const res = validateManifest({
      ...valid,
      contributes: {
        menu: [{ id: 'm', title: 'М' }],
        jobs: [{ id: 'j', title: 'Дж', intervalSeconds: -5 }],
      },
    });
    expect(res.ok).toBe(false);
    expect(res.errors.join('\n')).toMatch(/menu\[0\]\.pageId/);
    expect(res.errors.join('\n')).toMatch(/jobs\[0\]\.intervalSeconds/);
  });
});

describe('proposed_pageFieldValue: значения полей формы', () => {
  const text: proposed_PageField = { name: 'q', label: 'Поиск', kind: 'text' };
  const number: proposed_PageField = { name: 'n', label: 'Число', kind: 'number' };
  const date: proposed_PageField = { name: 'd', label: 'Дата', kind: 'date' };
  const select: proposed_PageField = {
    name: 's',
    label: 'Выбор',
    kind: 'select',
    options: [
      { value: 'all', label: 'Все' },
      { value: 'overdue', label: 'Просроченные' },
    ],
  };
  const checkbox: proposed_PageField = { name: 'c', label: 'Флажок', kind: 'checkbox' };
  const multiselect: proposed_PageField = {
    name: 'ids',
    label: 'Контрагенты',
    kind: 'multiselect',
    options: [
      { value: 'a', label: 'А' },
      { value: 'b', label: 'Б' },
    ],
  };

  it('пустое значение и отсутствие параметра означают «не задано»', () => {
    expect(proposed_pageFieldValue(text, {})).toBeUndefined();
    expect(proposed_pageFieldValue(text, { q: '   ' })).toBeUndefined();
    expect(proposed_pageFieldValue(checkbox, {})).toBeUndefined();
  });

  it('text и select возвращают строку без пробелов по краям', () => {
    expect(proposed_pageFieldValue(text, { q: '  двигатель  ' })).toBe('двигатель');
    expect(proposed_pageFieldValue(select, { s: 'overdue' })).toBe('overdue');
  });

  it('select вне списка и number с мусором игнорируются', () => {
    expect(proposed_pageFieldValue(select, { s: 'nope' })).toBeUndefined();
    expect(proposed_pageFieldValue(number, { n: 'abc' })).toBeUndefined();
    expect(proposed_pageFieldValue(number, { n: '12,5' })).toBeUndefined();
    expect(proposed_pageFieldValue(number, { n: '12.5' })).toBe(12.5);
  });

  it('date — миллисекунды начала суток UTC, несуществующая дата отбрасывается', () => {
    expect(proposed_pageFieldValue(date, { d: '2026-12-28' })).toBe(Date.UTC(2026, 11, 28));
    expect(proposed_pageFieldValue(date, { d: '2026-02-31' })).toBeUndefined();
    expect(proposed_pageFieldValue(date, { d: '28.12.2026' })).toBeUndefined();
  });

  it('checkbox: true по «1/true/on/yes», false по «0/false/off/no», мусор — не задано', () => {
    expect(proposed_pageFieldValue(checkbox, { c: 'true' })).toBe(true);
    expect(proposed_pageFieldValue(checkbox, { c: 'ON' })).toBe(true);
    expect(proposed_pageFieldValue(checkbox, { c: '1' })).toBe(true);
    expect(proposed_pageFieldValue(checkbox, { c: 'yes' })).toBe(true);
    expect(proposed_pageFieldValue(checkbox, { c: 'false' })).toBe(false);
    expect(proposed_pageFieldValue(checkbox, { c: '0' })).toBe(false);
    expect(proposed_pageFieldValue(checkbox, { c: 'off' })).toBe(false);
    expect(proposed_pageFieldValue(checkbox, { c: 'no' })).toBe(false);
    expect(proposed_pageFieldValue(checkbox, { c: 'abc' })).toBeUndefined();
  });

  it('initial используется, когда параметра в адресе нет', () => {
    const withInitial: proposed_PageField = { ...select, initial: 'all' };
    expect(proposed_pageFieldValue(withInitial, {})).toBe('all');
    expect(proposed_pageFieldValue(withInitial, { s: 'overdue' })).toBe('overdue');
  });

  it('повторяющийся параметр: обычное поле берёт последнее значение', () => {
    expect(proposed_pageFieldValue(text, { q: ['первое', 'второе'] })).toBe('второе');
    expect(proposed_pageFieldValue(checkbox, { c: ['false', 'true'] })).toBe(true);
    expect(proposed_pageFieldValue(text, { q: [] })).toBeUndefined();
  });

  it('multiselect: все значения параметра — без дублей, пустых и значений вне options', () => {
    expect(proposed_pageFieldValue(multiselect, { ids: ['b', ' a ', 'a', 'мусор', ''] })).toEqual(['b', 'a']);
    expect(proposed_pageFieldValue(multiselect, { ids: 'a' })).toEqual(['a']);
    expect(proposed_pageFieldValue(multiselect, { ids: ['мусор'] })).toBeUndefined();
    expect(proposed_pageFieldValue(multiselect, {})).toBeUndefined();
  });

  it('multiselect: initial может быть массивом и тоже чистится по options', () => {
    const withInitial: proposed_PageField = { ...multiselect, initial: ['a', 'мусор'] };
    expect(proposed_pageFieldValue(withInitial, {})).toEqual(['a']);
    expect(proposed_pageFieldValue(withInitial, { ids: ['b'] })).toEqual(['b']);
  });
});

describe('proposed_pageFormFilters: фильтры из полей формы', () => {
  const fields: readonly proposed_PageField[] = [
    { name: 'startMs', label: 'С', kind: 'date' },
    { name: 'dueState', label: 'Срок', kind: 'select', options: [{ value: 'overdue', label: 'Просроченные' }] },
    { name: 'q', label: 'Поиск', kind: 'text' },
  ];

  it('в фильтры попадают только заданные поля', () => {
    expect(proposed_pageFormFilters(fields, {})).toEqual({});
    expect(proposed_pageFormFilters(fields, { startMs: '', q: '  ' })).toEqual({});
    expect(
      proposed_pageFormFilters(fields, { startMs: '2026-12-01', dueState: 'overdue', q: 'abc' }),
    ).toEqual({ startMs: Date.UTC(2026, 11, 1), dueState: 'overdue', q: 'abc' });
  });

  it('мусор в адресе не попадает в фильтры отчёта', () => {
    expect(proposed_pageFormFilters(fields, { startMs: 'вчера', dueState: 'nope' })).toEqual({});
  });

  it('multiselect попадает в фильтры массивом, остальные поля — последним значением', () => {
    const withMulti: readonly proposed_PageField[] = [
      ...fields,
      {
        name: 'ids',
        label: 'Контрагенты',
        kind: 'multiselect',
        options: [
          { value: 'a', label: 'А' },
          { value: 'b', label: 'Б' },
        ],
      },
    ];
    expect(
      proposed_pageFormFilters(withMulti, { q: ['первое', 'второе'], ids: ['a', 'b', 'мусор'] }),
    ).toEqual({ q: 'второе', ids: ['a', 'b'] });
    expect(proposed_pageFormFilters(withMulti, { ids: ['мусор'] })).toEqual({});
  });
});
