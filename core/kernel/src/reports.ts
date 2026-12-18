import { existsSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import type {
  ReportContribution,
  proposed_ReportBuilder,
  proposed_ReportDataPort,
  proposed_ReportDescriptor,
  proposed_ReportFilters,
  proposed_ReportRegistry,
  proposed_ReportResult,
} from '@matrica4/contract';

/**
 * Реестр отчётов ядра (proposed_*-расширение Ф1).
 *
 * Ядро загружает entry из `contributes.reports` активных модулей
 * (`default` обязан быть функцией-билдером) и отдаёт модулям только
 * read-only фасад `proposed_ReportRegistry`. Регистрация и выгрузка —
 * внутренние операции ядра; исполнение изолировано от падений билдера.
 */

interface LoadedReport {
  descriptor: proposed_ReportDescriptor;
  build: proposed_ReportBuilder;
}

/** Проверка формы результата, который вернул билдер модуля. */
function normalizeResult(key: string, raw: unknown): proposed_ReportResult {
  if (typeof raw !== 'object' || raw === null) {
    return { ok: false, error: `отчёт ${key} вернул не объект` };
  }
  const result = raw as Record<string, unknown>;
  if (result.ok === false) {
    return {
      ok: false,
      error: typeof result.error === 'string' && result.error.length > 0
        ? result.error
        : `отчёт ${key} вернул ошибку без текста`,
    };
  }
  if (result.ok !== true) {
    return { ok: false, error: `отчёт ${key} вернул результат без поля ok` };
  }
  if (!Array.isArray(result.columns) || !Array.isArray(result.rows)) {
    return { ok: false, error: `отчёт ${key} вернул ok без массивов columns/rows` };
  }
  if (typeof result.reportId !== 'string' || typeof result.title !== 'string') {
    return { ok: false, error: `отчёт ${key} вернул ok без reportId/title` };
  }
  return raw as proposed_ReportResult;
}

export class ReportHub {
  private readonly entries = new Map<string, LoadedReport>();

  /** Read-only фасад для `ModuleContext.proposed_reports`. */
  readonly api: proposed_ReportRegistry;

  constructor() {
    this.api = Object.freeze({
      list: () => this.list(),
      has: (key: string) => this.entries.has(key),
      execute: (key: string, data: proposed_ReportDataPort, filters?: proposed_ReportFilters) =>
        this.execute(key, data, filters),
    });
  }

  list(): readonly proposed_ReportDescriptor[] {
    const descriptors = [...this.entries.values()]
      .map((entry) => entry.descriptor)
      .sort((a, b) => a.key.localeCompare(b.key));
    return Object.freeze(descriptors);
  }

  /**
   * Атомарная загрузка отчётов модуля: сначала импортируются и проверяются
   * ВСЕ entry, и только потом регистрируются. Ошибка любого entry не оставляет
   * модуль наполовину зарегистрированным.
   */
  async loadModule(
    moduleName: string,
    moduleDir: string,
    contributions: readonly ReportContribution[],
    log: (line: string) => void,
  ): Promise<void> {
    const moduleRoot = resolve(moduleDir);
    const loaded: LoadedReport[] = [];
    for (const contribution of contributions) {
      const entryPath = resolve(moduleDir, contribution.entry);
      if (!entryPath.startsWith(moduleRoot + sep)) {
        throw new Error(
          `отчёт ${contribution.id}: entry ${contribution.entry} выходит за каталог модуля`,
        );
      }
      if (!existsSync(entryPath)) {
        throw new Error(`отчёт ${contribution.id}: entry ${contribution.entry} не найден`);
      }
      const imported = (await import(pathToFileURL(entryPath).href)) as { default?: unknown };
      if (typeof imported.default !== 'function') {
        throw new Error(
          `отчёт ${contribution.id}: entry ${contribution.entry} не экспортирует default-функцию builder`,
        );
      }
      const key = `${moduleName}.${contribution.id}`;
      loaded.push({
        descriptor: Object.freeze({
          key,
          module: moduleName,
          reportId: contribution.id,
          title: contribution.title,
        }),
        build: imported.default as proposed_ReportBuilder,
      });
    }
    for (const entry of loaded) {
      this.entries.set(entry.descriptor.key, entry);
      log(`[kernel] отчёт ${entry.descriptor.key} загружен из модуля ${moduleName}`);
    }
  }

  /** Снимает все отчёты модуля (после падения активации или при stop). */
  removeModule(moduleName: string): void {
    for (const [key, entry] of this.entries) {
      if (entry.descriptor.module === moduleName) this.entries.delete(key);
    }
  }

  clear(): void {
    this.entries.clear();
  }

  private async execute(
    key: string,
    data: proposed_ReportDataPort,
    filters?: proposed_ReportFilters,
  ): Promise<proposed_ReportResult> {
    const entry = this.entries.get(key);
    if (!entry) return { ok: false, error: `отчёт ${key} не найден` };
    try {
      const raw: unknown = await entry.build(data, filters);
      return normalizeResult(key, raw);
    } catch (err) {
      return { ok: false, error: `отчёт ${key} упал: ${String(err)}` };
    }
  }
}
