/**
 * ЕДИНСТВЕННЫЙ файл-контракт API ядра Матрицы 4.
 *
 * Правила эволюции (D-031, концепт v4):
 * - Стабильное не ломается НИКОГДА. Разрешены только аддитивные расширения
 *   (новые опциональные поля, новые методы, новые типы).
 * - Эксперименты живут в неймспейсе `proposed_*` и могут меняться/исчезать.
 *   Модуль, использующий proposed-API, обязан объявить это в манифесте
 *   (`proposedApis`) — verifier следит.
 * - Верхней границы версии ядра в манифесте НЕТ (грабли until-build JetBrains):
 *   модуль объявляет только минимальную версию `coreApi`.
 * - Контракт не импортирует ничего. Ноль зависимостей — модуль компилируется
 *   против одного этого файла.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Версия API ядра
// ─────────────────────────────────────────────────────────────────────────────

/** Текущая версия API ядра (semver `major.minor.patch`). Только растёт. */
export const CORE_API_VERSION = '0.5.0';

/**
 * Сравнение semver-версий контракта: -1 | 0 | 1.
 * Нестрогий парс: нечисловой сегмент читается как 0 (fail-open в сторону
 * «версии равны», а не падения ядра на кривом манифесте — кривизну ловит
 * validateManifest раньше).
 */
export function compareCoreVersions(a: string, b: string): -1 | 0 | 1 {
  const pa = a.split('.').map((s) => Number.parseInt(s, 10) || 0);
  const pb = b.split('.').map((s) => Number.parseInt(s, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x < y) return -1;
    if (x > y) return 1;
  }
  return 0;
}

// ─────────────────────────────────────────────────────────────────────────────
// Манифест модуля
// ─────────────────────────────────────────────────────────────────────────────

/** Пункт меню, который модуль вкладывает в оболочку. */
export interface MenuContribution {
  /** Уникальный в пределах модуля id пункта. */
  id: string;
  /** Отображаемое название (русский — язык интерфейса завода). */
  title: string;
  /** id страницы (PageContribution.id), которую открывает пункт. */
  pageId: string;
  /** Порядок сортировки внутри группы; меньше — выше. */
  order?: number;
}

/** Страница, которую модуль отдаёт оболочке. */
export interface PageContribution {
  id: string;
  title: string;
  /**
   * Путь до реализации страницы относительно корня модуля (существование
   * проверяет verifier). С Ф1.5 default-экспорт файла — `proposed_PageProvider`:
   * модуль возвращает описание страницы, оболочка рендерит его сама.
   */
  entry: string;
}

/**
 * Отчёт-пресет, который модуль вкладывает в движок отчётов.
 *
 * Механизм исполнения определён в Ф1 как `proposed_*`-расширение: ядро
 * загружает `entry` как модуль с default-экспортом `proposed_ReportBuilder`
 * и отдаёт реестр загруженных отчётов через `ModuleContext.proposed_reports`.
 * Модули НЕ импортируют чужие entry напрямую; код отчёта читает данные
 * только через переданный `proposed_ReportDataPort`.
 */
export interface ReportContribution {
  id: string;
  title: string;
  /** Путь до builder-реализации относительно корня модуля. */
  entry: string;
}

/**
 * Таблица данных модуля. Ядро (core/data) исполняет миграции по декларациям —
 * модулям запрещён собственный DDL. В Ф0 декларация только валидируется;
 * исполнение — Ф2 (мост). Поле `sync` — задел под расширяемый офлайн-синк.
 */
export interface TableContribution {
  /** Имя таблицы. Обязан начинаться с `<module>_` — границу проверяет verifier. */
  name: string;
  /** Участвует ли таблица в офлайн-синхронизации клиентов. */
  sync?: boolean;
}

/** Фоновая задача модуля (исполняется ядром по расписанию). */
export interface JobContribution {
  id: string;
  title: string;
  /** Интервал в секундах (декларативный; исполнение — kernel). */
  intervalSeconds: number;
}

/**
 * Декларативные вклады модуля. Оболочка рендерит их сама (VS Code
 * contribution points, Odoo).
 *
 * Глобальный ключ любого вклада — `<module>.<id>`: id уникален ВНУТРИ модуля
 * (проверяет validateManifest), между модулями коллизий нет по построению.
 * Зафиксировано до Ф1, чтобы реестр отчётов не строился на голых id.
 */
export interface ModuleContributions {
  menu?: MenuContribution[];
  pages?: PageContribution[];
  reports?: ReportContribution[];
  tables?: TableContribution[];
  jobs?: JobContribution[];
}

/**
 * Манифест модуля — файл `manifest.json` в корне папки модуля.
 * Модуль = папка с манифестом.
 */
export interface ModuleManifest {
  /** Машинное имя: `^[a-z][a-z0-9-]*$`, уникально среди модулей. */
  name: string;
  /** Версия модуля (semver). */
  version: string;
  /** Отображаемое название. */
  title: string;
  /** МИНИМАЛЬНАЯ версия API ядра (semver). Верхней границы нет — намеренно. */
  coreApi: string;
  /** Путь до entry-файла модуля относительно корня модуля. */
  entry: string;
  /** Имена модулей, которые должны быть активированы раньше. */
  dependencies?: string[];
  /** proposed_*-API, которые модуль сознательно использует. */
  proposedApis?: string[];
  contributes?: ModuleContributions;
}

// ─────────────────────────────────────────────────────────────────────────────
// Валидация манифеста (pure, без зависимостей — используют kernel и CI-verifier)
// ─────────────────────────────────────────────────────────────────────────────

export interface ManifestValidationResult {
  ok: boolean;
  /** Человекочитаемые ошибки; пусто при ok=true. */
  errors: string[];
}

const NAME_RE = /^[a-z][a-z0-9-]*$/;
const SEMVER_RE = /^\d+\.\d+\.\d+$/;

/**
 * Путь вклада (entry/pages/reports) обязан оставаться внутри каталога модуля:
 * относительный, без `..`-сегментов, не абсолютный. Чисто строковая проверка —
 * контракт не импортирует node:path.
 */
function isContainedRelativePath(p: string): boolean {
  if (p.length === 0) return false;
  if (p.startsWith('/') || p.startsWith('\\')) return false;
  if (/^[A-Za-z]:/.test(p)) return false;
  const segments = p.split(/[\\/]/);
  return segments.every((s) => s !== '..' && s !== '');
}

/** Проверка незнакомого JSON на соответствие ModuleManifest. Не бросает. */
export function validateManifest(raw: unknown): ManifestValidationResult {
  const errors: string[] = [];
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, errors: ['манифест должен быть JSON-объектом'] };
  }
  const m = raw as Record<string, unknown>;

  if (typeof m.name !== 'string' || !NAME_RE.test(m.name)) {
    errors.push(`name: обязателен и должен матчить ${NAME_RE} (получено: ${JSON.stringify(m.name)})`);
  }
  if (typeof m.version !== 'string' || !SEMVER_RE.test(m.version)) {
    errors.push(`version: обязателен, semver major.minor.patch (получено: ${JSON.stringify(m.version)})`);
  }
  if (typeof m.title !== 'string' || m.title.length === 0) {
    errors.push('title: обязателен и непуст');
  }
  if (typeof m.coreApi !== 'string' || !SEMVER_RE.test(m.coreApi)) {
    errors.push(`coreApi: обязателен, semver минимальной версии ядра (получено: ${JSON.stringify(m.coreApi)})`);
  }
  if (typeof m.entry !== 'string' || m.entry.length === 0) {
    errors.push('entry: обязателен — путь до entry-файла относительно корня модуля');
  } else if (!isContainedRelativePath(m.entry)) {
    errors.push(`entry: путь обязан оставаться внутри каталога модуля (без «..» и абсолютных путей): ${m.entry}`);
  }
  if (m.dependencies !== undefined) {
    if (!Array.isArray(m.dependencies) || m.dependencies.some((d) => typeof d !== 'string')) {
      errors.push('dependencies: массив строк-имён модулей');
    }
  }
  if (m.proposedApis !== undefined) {
    if (
      !Array.isArray(m.proposedApis) ||
      m.proposedApis.some((p) => typeof p !== 'string' || !p.startsWith('proposed_'))
    ) {
      errors.push('proposedApis: массив строк с префиксом proposed_');
    }
  }
  if (m.contributes !== undefined) {
    errors.push(...validateContributions(m.contributes, typeof m.name === 'string' ? m.name : ''));
  }
  return { ok: errors.length === 0, errors };
}

function validateContributions(raw: unknown, moduleName: string): string[] {
  const errors: string[] = [];
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return ['contributes: должен быть объектом'];
  }
  const c = raw as Record<string, unknown>;
  const checkArray = (
    key: string,
    uniqueField: string,
    itemCheck: (item: Record<string, unknown>, at: string) => void,
  ) => {
    const value = c[key];
    if (value === undefined) return;
    if (!Array.isArray(value)) {
      errors.push(`contributes.${key}: должен быть массивом`);
      return;
    }
    const seen = new Set<string>();
    value.forEach((item, i) => {
      if (typeof item !== 'object' || item === null) {
        errors.push(`contributes.${key}[${i}]: должен быть объектом`);
        return;
      }
      const record = item as Record<string, unknown>;
      const uniqueValue = record[uniqueField];
      if (typeof uniqueValue === 'string') {
        if (seen.has(uniqueValue)) {
          errors.push(`contributes.${key}[${i}].${uniqueField}: дубликат "${uniqueValue}" внутри модуля`);
        }
        seen.add(uniqueValue);
      }
      itemCheck(record, `contributes.${key}[${i}]`);
    });
  };
  const requireString = (item: Record<string, unknown>, field: string, at: string) => {
    if (typeof item[field] !== 'string' || (item[field] as string).length === 0) {
      errors.push(`${at}.${field}: обязателен и непуст`);
    }
  };
  const requireContainedPath = (item: Record<string, unknown>, field: string, at: string) => {
    requireString(item, field, at);
    if (typeof item[field] === 'string' && item[field].length > 0 && !isContainedRelativePath(item[field] as string)) {
      errors.push(`${at}.${field}: путь обязан оставаться внутри каталога модуля (без «..» и абсолютных путей)`);
    }
  };
  checkArray('menu', 'id', (item, at) => {
    requireString(item, 'id', at);
    requireString(item, 'title', at);
    requireString(item, 'pageId', at);
    if (item.order !== undefined && (typeof item.order !== 'number' || !Number.isFinite(item.order))) {
      errors.push(`${at}.order: должен быть конечным числом`);
    }
  });
  checkArray('pages', 'id', (item, at) => {
    requireString(item, 'id', at);
    requireString(item, 'title', at);
    requireContainedPath(item, 'entry', at);
  });
  checkArray('reports', 'id', (item, at) => {
    requireString(item, 'id', at);
    requireString(item, 'title', at);
    requireContainedPath(item, 'entry', at);
  });
  checkArray('tables', 'name', (item, at) => {
    requireString(item, 'name', at);
    if (typeof item.name === 'string' && moduleName && !item.name.startsWith(`${moduleName.replaceAll('-', '_')}_`)) {
      errors.push(`${at}.name: таблица модуля обязана начинаться с "${moduleName.replaceAll('-', '_')}_"`);
    }
    if (item.sync !== undefined && typeof item.sync !== 'boolean') {
      errors.push(`${at}.sync: должен быть boolean (получено ${JSON.stringify(item.sync)})`);
    }
  });
  checkArray('jobs', 'id', (item, at) => {
    requireString(item, 'id', at);
    requireString(item, 'title', at);
    if (typeof item.intervalSeconds !== 'number' || !Number.isFinite(item.intervalSeconds) || item.intervalSeconds <= 0) {
      errors.push(`${at}.intervalSeconds: положительное число секунд`);
    }
  });
  return errors;
}

// ─────────────────────────────────────────────────────────────────────────────
// proposed_* (Ф1 — пилот модуля отчётов; API может меняться/исчезать)
// ─────────────────────────────────────────────────────────────────────────────

/** Значение ячейки таблицы отчёта (сериализуемое, без БД-типов). */
export type proposed_ReportCellValue = string | number | boolean | null;

/** Строка результата отчёта: колонка → значение. */
export type proposed_ReportRow = Record<string, proposed_ReportCellValue>;

/** Итоги отчёта (именованные счётчики/суммы). */
export type proposed_ReportTotals = Record<string, number>;

/** Описание колонки отчёта. */
export interface proposed_ReportColumn {
  key: string;
  label: string;
  kind?: 'text' | 'number' | 'date' | 'datetime';
  align?: 'left' | 'right';
}

/** Живая сущность EAV-слоя в проекции, не зависящей от SQL-диалекта. */
export interface proposed_ReportEntity {
  id: string;
  /** Код типа сущности (`entity_types.code`), например `employee`. */
  typeCode: string;
  /** Атрибуты сущности: код атрибута → значение (как хранится в EAV). */
  attrs: Readonly<Record<string, unknown>>;
}

/**
 * Read-only порт данных для переносимого кода отчётов.
 *
 * Реализуется адаптерами вне модуля: локальная SQLite-реплика и серверный
 * PostgreSQL дают один и тот же контракт; модуль не знает ни драйвера, ни
 * диалекта SQL (боль №4: отчёты доступны вебу, планшету и ИИ).
 * Адаптер — доверенный читатель: белый список таблиц/типов проверяет он сам.
 */
export interface proposed_ReportDataPort {
  /** Все неудалённые сущности указанного типа (EAV). */
  listEntities(typeCode: string): Promise<readonly proposed_ReportEntity[]>;
  /** Строки строгого справочника/таблицы по имени из белого списка адаптера. */
  listRows(table: string): Promise<readonly Readonly<Record<string, proposed_ReportCellValue>>[]>;
}

/** Параметры фильтрации отчёта (форма — у конкретного отчёта). */
export type proposed_ReportFilters = Readonly<Record<string, unknown>>;

/**
 * Раскладка печатной формы отчёта (перенос `ReportPrintLayout` v3).
 *
 * Отчёт — это данные; раскладка говорит рендереру, как их печатать:
 * базовый/заголовочный кегль, скрытые колонки и кегль по конкретным колонкам.
 * `sections` — включение необязательных блоков печати по ключам отчёта.
 */
export interface proposed_ReportPrintLayout {
  /** Базовый кегль, px. */
  basePx: number;
  /** Кегль заголовка, px. */
  headerPx: number;
  /** Ключи колонок, которые не печатаются (иерархия держится на обязательных). */
  hidden: readonly string[];
  /** Кегль по ключам колонок (переопределяет `basePx`). */
  fontPx: Readonly<Record<string, number>>;
  /** Включённость необязательных блоков печати по ключам отчёта. */
  sections?: Readonly<Record<string, boolean>>;
}

/** Успешный результат построения отчёта. */
export interface proposed_ReportSuccess {
  ok: true;
  /** Локальный id вклада `contributes.reports[].id`. */
  reportId: string;
  title: string;
  subtitle?: string;
  columns: readonly proposed_ReportColumn[];
  rows: readonly proposed_ReportRow[];
  totals?: proposed_ReportTotals;
  /** Раскладка печати; отсутствует — рендерер берёт свою по умолчанию. */
  printLayout?: proposed_ReportPrintLayout;
  /** Сноски под таблицей (методика расчёта, оговорки). */
  footerNotes?: readonly string[];
  generatedAt: number;
}

/** Результат построения отчёта: данные или человекочитаемая ошибка. */
export type proposed_ReportResult =
  | proposed_ReportSuccess
  | { ok: false; error: string };

/** Сигнатура builder-реализации отчёта (default export из `ReportContribution.entry`). */
export type proposed_ReportBuilder = (
  data: proposed_ReportDataPort,
  filters: proposed_ReportFilters | undefined,
) => proposed_ReportResult | Promise<proposed_ReportResult>;

/** Дескриптор загруженного ядром отчёта. */
export interface proposed_ReportDescriptor {
  /** Глобальный ключ `<module>.<id>`. */
  key: string;
  module: string;
  reportId: string;
  title: string;
}

/**
 * Реестр отчётов активных модулей. Ядро загружает entry из
 * `contributes.reports` и отдаёт реестр через `ModuleContext.proposed_reports`.
 * Исполнение — только поверх переданного порта данных.
 */
export interface proposed_ReportRegistry {
  list(): readonly proposed_ReportDescriptor[];
  has(key: string): boolean;
  execute(
    key: string,
    data: proposed_ReportDataPort,
    filters?: proposed_ReportFilters,
  ): Promise<proposed_ReportResult>;
}

// ─────────────────────────────────────────────────────────────────────────────
// Runtime-контракт: то, что модуль получает и отдаёт при активации
// ─────────────────────────────────────────────────────────────────────────────

/** Отписка от события. */
export type Unsubscribe = () => void;

/**
 * Шина событий in-process. Интерфейс намеренно асинхронно-нейтральный:
 * позже её можно подложить брокером без правки модулей (концепт v4).
 *
 * Топики неймспейсятся именем модуля-издателя: `<module>.<event>`.
 * Ядро ЭНФОРСИТ префикс на publish: модуль может публиковать только в свой
 * неймспейс; чужой топик отбрасывается с записью в журнал (подписка на любые
 * топики свободна). События ядра — в неймспейсе `kernel.*`.
 *
 * Семантика подписки: каждый вызов subscribe — независимая подписка, даже с
 * той же функцией-обработчиком; unsubscribe снимает ровно свою. Ошибка (или
 * reject async-обработчика) изолируется ядром и не глушит остальных.
 */
export interface EventBus {
  publish(topic: string, payload: unknown): void;
  subscribe(topic: string, handler: (payload: unknown) => void | Promise<void>): Unsubscribe;
}

/** Журнал модуля (ядро префиксует записи именем модуля). */
export interface ModuleLogger {
  info(message: string, extra?: Record<string, unknown>): void;
  warn(message: string, extra?: Record<string, unknown>): void;
  error(message: string, extra?: Record<string, unknown>): void;
}

/** Состояние здоровья модуля. */
export type ModuleHealthStatus = 'ok' | 'degraded' | 'failed';

export interface ModuleHealth {
  status: ModuleHealthStatus;
  message?: string;
}

/**
 * Контекст, который ядро передаёт модулю при активации.
 * Это ЕДИНСТВЕННАЯ дверь модуля в ядро — модуль не импортирует kernel.
 */
export interface ModuleContext {
  /** Манифест самого модуля (прочитан и провалидирован ядром). */
  readonly manifest: ModuleManifest;
  /** Версия API ядра, под которой модуль запущен. */
  readonly coreApiVersion: string;
  readonly events: EventBus;
  readonly log: ModuleLogger;
  /**
   * proposed_*-расширение Ф1: реестр отчётов, загруженных ядром из
   * `contributes.reports`. Есть у активного модуля; проверяй наличие.
   */
  readonly proposed_reports?: proposed_ReportRegistry;
  /**
   * proposed_*-расширение Ф1.5: реестр декларативных страниц, загруженных
   * ядром из `contributes.pages`. Есть у активного модуля; проверяй наличие.
   */
  readonly proposed_pages?: proposed_PageRegistry;
}

/** Что модуль возвращает из activate(). Всё опционально. */
export interface ModuleInstance {
  /** Вызывается при штатной остановке ядра. Горячей выгрузки нет — обновление модуля = рестарт. */
  deactivate?(): void | Promise<void>;
  /** Ядро опрашивает здоровье; отсутствие метода = 'ok'. */
  health?(): ModuleHealth;
}

/**
 * Сигнатура entry-модуля: `export default activate`.
 * Бросок из activate НЕ роняет ядро: модуль помечается failed (safe mode).
 */
export type ModuleActivate = (ctx: ModuleContext) => ModuleInstance | Promise<ModuleInstance>;

// ─────────────────────────────────────────────────────────────────────────────
// proposed_* (Ф1.5 — UI-ядро: декларативные страницы)
// ─────────────────────────────────────────────────────────────────────────────
//
// Модуль НЕ рисует интерфейс: он возвращает описание страницы
// (`proposed_PageView`), а оболочка (`core/ui-shell`) рендерит его сама.
// Блок `report` ссылается на отчёт по ключу — исполняет его оболочка.

/** Колонка таблицы страницы — та же форма, что у отчёта. */
export interface proposed_PageColumn {
  key: string;
  label: string;
  kind?: 'text' | 'number' | 'date' | 'datetime';
  align?: 'left' | 'right';
}

export interface proposed_PageTextBlock {
  kind: 'text';
  text: string;
}

/** Встроенный отчёт: оболочка исполняет его через реестр отчётов ядра. */
export interface proposed_PageReportBlock {
  kind: 'report';
  /** Глобальный ключ отчёта `<module>.<id>`. */
  reportKey: string;
  filters?: proposed_ReportFilters;
  title?: string;
}

export interface proposed_PageTableBlock {
  kind: 'table';
  title?: string;
  columns: readonly proposed_PageColumn[];
  rows: readonly proposed_ReportRow[];
}

export interface proposed_PageStatItem {
  label: string;
  value: proposed_ReportCellValue;
}

export interface proposed_PageStatsBlock {
  kind: 'stats';
  title?: string;
  items: readonly proposed_PageStatItem[];
}

export interface proposed_PageLink {
  title: string;
  /** Глобальный ключ страницы `<module>.<id>`. */
  pageKey: string;
}

export interface proposed_PageLinksBlock {
  kind: 'links';
  title?: string;
  items: readonly proposed_PageLink[];
}

/** Вид поля формы страницы. */
export type proposed_PageFieldKind = 'text' | 'number' | 'date' | 'select' | 'checkbox' | 'multiselect';

/** Допустимое значение поля `select` / `multiselect`. */
export interface proposed_PageFieldOption {
  value: string;
  label: string;
}

/**
 * Поле формы страницы.
 *
 * Значение поля приходит провайдеру в `proposed_PageContext.params` под своим
 * именем. Форма отправляется `GET` на ту же страницу — записи нет: форма
 * меняет только параметры адреса, поэтому ссылку на отфильтрованную страницу
 * можно переслать.
 */
export interface proposed_PageField {
  /** Имя параметра адреса (`?имя=значение`). */
  name: string;
  label: string;
  kind: proposed_PageFieldKind;
  /** Подсказка под подписью поля. */
  hint?: string;
  /**
   * Допустимые значения `select` / `multiselect`; значение вне списка
   * игнорируется. У `multiselect` список обязателен (может быть пустым —
   * тогда поле рисуется без вариантов).
   */
  options?: readonly proposed_PageFieldOption[];
  /**
   * Значение по умолчанию, если параметра в адресе нет. У `multiselect` —
   * строка или массив строк (несколько отметок по умолчанию).
   */
  initial?: string | readonly string[];
}

/**
 * Форма ввода параметров страницы: модуль только объявляет поля, оболочка
 * рисует их сама. Кнопки отправки и сброса — тоже оболочка.
 */
export interface proposed_PageFormBlock {
  kind: 'form';
  title?: string;
  fields: readonly proposed_PageField[];
  submitLabel?: string;
  resetLabel?: string;
}

export type proposed_PageBlock =
  | proposed_PageTextBlock
  | proposed_PageReportBlock
  | proposed_PageTableBlock
  | proposed_PageStatsBlock
  | proposed_PageLinksBlock
  | proposed_PageFormBlock;

/** Описание страницы: заголовок и блоки. Никакой разметки и никакого HTML. */
export interface proposed_PageView {
  title: string;
  subtitle?: string;
  blocks: readonly proposed_PageBlock[];
}

export interface proposed_PageDescriptor {
  /** Глобальный ключ `<module>.<id>`. */
  key: string;
  module: string;
  pageId: string;
  title: string;
}

/**
 * Параметры адреса страницы: имя параметра → значение.
 *
 * Параметр, пришедший один раз, — строка; пришедший несколько раз (форма с
 * одинаковыми именами полей) — массив значений **в порядке появления**.
 */
export type proposed_PageParams = Readonly<Record<string, string | readonly string[]>>;

/** Что получает провайдер страницы: read-only порт данных и параметры запроса. */
export interface proposed_PageContext {
  data: proposed_ReportDataPort;
  /**
   * Параметры адреса страницы. Поле, объявленное не как `multiselect`, берёт
   * **последнее** значение повторяющегося параметра (на этом держится
   * `checkbox`: скрытое поле `false` + флажок `true`); `multiselect` берёт все.
   */
  params: proposed_PageParams;
}

/** Сигнатура entry страницы (default-экспорт из `PageContribution.entry`). */
export type proposed_PageProvider = (
  ctx: proposed_PageContext,
) => proposed_PageView | Promise<proposed_PageView>;

export type proposed_PageResult =
  | { ok: true; view: proposed_PageView }
  | { ok: false; error: string };

/** Реестр страниц активных модулей (read-only фасад для модулей и оболочек). */
export interface proposed_PageRegistry {
  list(): readonly proposed_PageDescriptor[];
  has(key: string): boolean;
  execute(key: string, ctx: proposed_PageContext): Promise<proposed_PageResult>;
}

// ─────────────────────────────────────────────────────────────────────────────
// proposed_* (Ф1.5 — формы ввода параметров страницы; только чтение)
// ─────────────────────────────────────────────────────────────────────────────

const PAGE_FIELD_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const PAGE_FIELD_TRUE = ['1', 'true', 'on', 'yes'];
const PAGE_FIELD_FALSE = ['0', 'false', 'off', 'no'];

/** Значения параметра списком: строка — один элемент, массив — как есть. */
function paramList(raw: string | readonly string[]): readonly string[] {
  return typeof raw === 'string' ? [raw] : raw;
}

/** Последнее значение повторяющегося параметра (`checkbox`: `false` + `true`). */
function lastParamValue(raw: string | readonly string[]): string | undefined {
  if (typeof raw === 'string') return raw;
  return raw.length > 0 ? raw[raw.length - 1] : undefined;
}

/**
 * Значение поля формы в виде значения фильтра отчёта.
 *
 * `undefined` — поле не задано, в фильтры не попадает: пустая строка, мусор в
 * адресе и значение `select` вне `options` одинаково означают «не задано».
 *
 * - `text` / `select` — строка без пробелов по краям; из повторяющегося
 *   параметра берётся **последнее** значение;
 * - `number` — конечное число;
 * - `date` — миллисекунды начала суток **UTC** (`2026-12-28` → `Date.UTC(2026, 11, 28)`);
 *   границы периода в своей таймзоне модуль достраивает сам;
 * - `checkbox` — `true` / `false` по известным токенам; параметра нет, нет
 *   `initial` или мусор — не задано;
 * - `multiselect` — **все** значения параметра: обрезанные, без пустых, без
 *   дублей и только из `options`; ни одного значения — «не задано».
 */
export function proposed_pageFieldValue(
  field: proposed_PageField,
  params: proposed_PageParams,
): unknown {
  const raw = params[field.name] ?? field.initial;
  if (raw === undefined) return undefined;

  if (field.kind === 'multiselect') {
    const allowed = field.options ? new Set(field.options.map((option) => option.value)) : null;
    const selected: string[] = [];
    for (const item of paramList(raw)) {
      const trimmed = String(item).trim();
      if (trimmed === '') continue;
      if (allowed && !allowed.has(trimmed)) continue;
      if (!selected.includes(trimmed)) selected.push(trimmed);
    }
    return selected.length > 0 ? Object.freeze(selected) : undefined;
  }

  const single = lastParamValue(raw);
  if (single === undefined) return undefined;
  const trimmed = single.trim();
  if (trimmed === '') return undefined;

  switch (field.kind) {
    case 'checkbox': {
      const token = trimmed.toLowerCase();
      if (PAGE_FIELD_TRUE.includes(token)) return true;
      if (PAGE_FIELD_FALSE.includes(token)) return false;
      return undefined;
    }
    case 'number': {
      const value = Number(trimmed);
      return Number.isFinite(value) ? value : undefined;
    }
    case 'date': {
      const match = PAGE_FIELD_DATE.exec(trimmed);
      if (!match) return undefined;
      const year = Number(match[1]);
      const month = Number(match[2]);
      const day = Number(match[3]);
      const ms = Date.UTC(year, month - 1, day);
      const check = new Date(ms);
      const sameDay =
        check.getUTCFullYear() === year &&
        check.getUTCMonth() === month - 1 &&
        check.getUTCDate() === day;
      return sameDay ? ms : undefined;
    }
    case 'select':
      if (field.options && !field.options.some((option) => option.value === trimmed)) {
        return undefined;
      }
      return trimmed;
    case 'text':
      return trimmed;
  }
}

/**
 * Фильтры отчёта из объявленных полей формы: только поля со значением.
 * Модуль строит фильтры из `ctx.params` тем же набором полей, что объявил
 * в блоке `form`, — форма и фильтры не расходятся.
 */
export function proposed_pageFormFilters(
  fields: readonly proposed_PageField[],
  params: proposed_PageParams,
): proposed_ReportFilters {
  const filters: Record<string, unknown> = {};
  for (const field of fields) {
    const value = proposed_pageFieldValue(field, params);
    if (value !== undefined) filters[field.name] = value;
  }
  return filters;
}
