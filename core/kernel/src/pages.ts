import { existsSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import type {
  PageContribution,
  proposed_PageContext,
  proposed_PageDescriptor,
  proposed_PageProvider,
  proposed_PageRegistry,
  proposed_PageResult,
  proposed_PageView,
} from '@matrica4/contract';

/**
 * Реестр страниц ядра (proposed_*-расширение Ф1.5).
 *
 * Ядро загружает entry из `contributes.pages` активных модулей (default обязан
 * быть функцией-провайдером) и отдаёт модулям и оболочкам read-only фасад
 * `proposed_PageRegistry`. Регистрация и выгрузка — внутренние операции ядра;
 * падение провайдера возвращается как `{ ok: false, error }` и ядро не роняет.
 */

interface LoadedPage {
  descriptor: proposed_PageDescriptor;
  provide: proposed_PageProvider;
}

/** Проверка формы описания страницы, которое вернул модуль. */
function normalizeView(key: string, raw: unknown): proposed_PageResult {
  if (typeof raw !== 'object' || raw === null) {
    return { ok: false, error: `страница ${key} вернула не объект` };
  }
  const view = raw as Record<string, unknown>;
  if (typeof view.title !== 'string' || view.title.length === 0) {
    return { ok: false, error: `страница ${key} вернула описание без title` };
  }
  if (!Array.isArray(view.blocks)) {
    return { ok: false, error: `страница ${key} вернула описание без массива blocks` };
  }
  for (const [index, block] of view.blocks.entries()) {
    if (typeof block !== 'object' || block === null) {
      return { ok: false, error: `страница ${key}: blocks[${index}] не объект` };
    }
    const kind = (block as Record<string, unknown>).kind;
    if (
      kind !== 'text' &&
      kind !== 'report' &&
      kind !== 'table' &&
      kind !== 'stats' &&
      kind !== 'links' &&
      kind !== 'form'
    ) {
      return { ok: false, error: `страница ${key}: неизвестный вид блока blocks[${index}]` };
    }
    // Форма обязана нести массив полей: оболочка рендерит их, не зная модуль.
    if (kind === 'form') {
      const fields = (block as Record<string, unknown>).fields;
      if (!Array.isArray(fields)) {
        return { ok: false, error: `страница ${key}: blocks[${index}] формы без массива fields` };
      }
      for (const [fieldIndex, field] of fields.entries()) {
        const raw = field as Record<string, unknown> | null;
        const fieldKind = raw?.kind;
        if (
          typeof raw !== 'object' ||
          raw === null ||
          typeof raw.name !== 'string' ||
          typeof raw.label !== 'string' ||
          (fieldKind !== 'text' &&
            fieldKind !== 'number' &&
            fieldKind !== 'date' &&
            fieldKind !== 'select' &&
            fieldKind !== 'checkbox' &&
            fieldKind !== 'multiselect')
        ) {
          return {
            ok: false,
            error: `страница ${key}: blocks[${index}].fields[${fieldIndex}] — некорректное поле формы`,
          };
        }
        // `initial` проверяется у любого поля: оболочка и контракт читают его как
        // строку или массив строк, и число/объект здесь уронили бы рендер
        // вместо `{ ok: false }`.
        const initial = raw.initial;
        if (
          initial !== undefined &&
          typeof initial !== 'string' &&
          !(Array.isArray(initial) && initial.every((item) => typeof item === 'string'))
        ) {
          return {
            ok: false,
            error: `страница ${key}: blocks[${index}].fields[${fieldIndex}].initial — строка или массив строк`,
          };
        }
        // `multiselect` рисуется группой флажков по списку вариантов: оболочка
        // о модуле ничего не знает, поэтому список проверяет ядро. Пустой
        // список допустим (справочник может быть пуст), дубликаты значений —
        // нет: одна отметка не должна означать два варианта. Значение обязано
        // быть непустым и без пробелов по краям — контракт и оболочка обрезают
        // значения, и вариант с `value: ' a '` нельзя было бы отметить.
        if (fieldKind === 'multiselect') {
          const options = raw.options;
          if (!Array.isArray(options)) {
            return {
              ok: false,
              error: `страница ${key}: blocks[${index}].fields[${fieldIndex}] — multiselect без массива options`,
            };
          }
          const seen = new Set<string>();
          for (const [optionIndex, option] of options.entries()) {
            const item = option as Record<string, unknown> | null;
            if (
              typeof item !== 'object' ||
              item === null ||
              typeof item.value !== 'string' ||
              typeof item.label !== 'string'
            ) {
              return {
                ok: false,
                error: `страница ${key}: blocks[${index}].fields[${fieldIndex}].options[${optionIndex}] — вариант без value/label`,
              };
            }
            if (item.value === '' || item.value !== item.value.trim()) {
              return {
                ok: false,
                error: `страница ${key}: blocks[${index}].fields[${fieldIndex}].options[${optionIndex}] — value пустое или с пробелами по краям`,
              };
            }
            if (seen.has(item.value)) {
              return {
                ok: false,
                error: `страница ${key}: blocks[${index}].fields[${fieldIndex}] — дубликат значения "${item.value}" в options`,
              };
            }
            seen.add(item.value);
          }
        }
      }
    }
  }
  return { ok: true, view: raw as proposed_PageView };
}

export class PageHub {
  private readonly entries = new Map<string, LoadedPage>();

  /** Read-only фасад для `ModuleContext.proposed_pages` и оболочек. */
  readonly api: proposed_PageRegistry;

  constructor() {
    this.api = Object.freeze({
      list: () => this.list(),
      has: (key: string) => this.entries.has(key),
      execute: (key: string, ctx: proposed_PageContext) => this.execute(key, ctx),
    });
  }

  list(): readonly proposed_PageDescriptor[] {
    const descriptors = [...this.entries.values()]
      .map((entry) => entry.descriptor)
      .sort((a, b) => a.key.localeCompare(b.key));
    return Object.freeze(descriptors);
  }

  /**
   * Атомарная загрузка страниц модуля: сначала импортируются и проверяются
   * ВСЕ entry, и только потом регистрируются. Ошибка любого entry не оставляет
   * модуль наполовину зарегистрированным.
   */
  async loadModule(
    moduleName: string,
    moduleDir: string,
    contributions: readonly PageContribution[],
    log: (line: string) => void,
  ): Promise<void> {
    const moduleRoot = resolve(moduleDir);
    const loaded: LoadedPage[] = [];
    for (const contribution of contributions) {
      const entryPath = resolve(moduleDir, contribution.entry);
      if (!entryPath.startsWith(moduleRoot + sep)) {
        throw new Error(
          `страница ${contribution.id}: entry ${contribution.entry} выходит за каталог модуля`,
        );
      }
      if (!existsSync(entryPath)) {
        throw new Error(`страница ${contribution.id}: entry ${contribution.entry} не найден`);
      }
      const imported = (await import(pathToFileURL(entryPath).href)) as { default?: unknown };
      if (typeof imported.default !== 'function') {
        throw new Error(
          `страница ${contribution.id}: entry ${contribution.entry} не экспортирует default-функцию провайдера`,
        );
      }
      loaded.push({
        descriptor: Object.freeze({
          key: `${moduleName}.${contribution.id}`,
          module: moduleName,
          pageId: contribution.id,
          title: contribution.title,
        }),
        provide: imported.default as proposed_PageProvider,
      });
    }
    for (const entry of loaded) {
      this.entries.set(entry.descriptor.key, entry);
      log(`[kernel] страница ${entry.descriptor.key} загружена из модуля ${moduleName}`);
    }
  }

  /** Снимает все страницы модуля (после падения активации или при stop). */
  removeModule(moduleName: string): void {
    for (const [key, entry] of this.entries) {
      if (entry.descriptor.module === moduleName) this.entries.delete(key);
    }
  }

  clear(): void {
    this.entries.clear();
  }

  private async execute(key: string, ctx: proposed_PageContext): Promise<proposed_PageResult> {
    const entry = this.entries.get(key);
    if (!entry) return { ok: false, error: `страница ${key} не найдена` };
    try {
      const raw: unknown = await entry.provide(ctx);
      return normalizeView(key, raw);
    } catch (err) {
      return { ok: false, error: `страница ${key} упала: ${String(err)}` };
    }
  }
}
