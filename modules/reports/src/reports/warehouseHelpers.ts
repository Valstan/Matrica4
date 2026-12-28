/**
 * Подписи домена склада (перенос `presets/warehouse.ts` и
 * `shared/src/domain/warehouseLocations.ts` v3).
 *
 * Здесь только тексты и правила подписей — чтение таблиц лежит в
 * `strictWarehouse.ts`.
 */

/** Прочерк вместо отсутствующей подписи (как `HUMAN_LABEL_DASH` v3). */
export const HUMAN_LABEL_DASH = '—';

/** Двигатель без номера (как `UNKNOWN_ENGINE_NUMBER_LABEL` v3). */
export const UNKNOWN_ENGINE_NUMBER_LABEL = '(без номера)';

/**
 * Предел строк `listRows` по умолчанию в адаптерах `core/data`.
 * Адаптер настраивается (`rowLimit`), поэтому это подсказка, а не гарантия:
 * по ней отчёт честно предупреждает, что журнал мог прийти не полностью.
 */
export const REPORT_ROW_LIMIT_DEFAULT = 200_000;

/** Типы складских движений v3 (`StockMovementType`) → подпись оператору. */
export const MOVEMENT_TYPE_LABELS: Readonly<Record<string, string>> = {
  receipt: 'Приход',
  issue: 'Расход',
  transfer_in: 'Перемещение (приход)',
  transfer_out: 'Перемещение (расход)',
  writeoff: 'Списание',
  inventory_surplus: 'Инвентаризация: излишек',
  inventory_shortage: 'Инвентаризация: недостача',
  dismantle_in: 'Разборка → ремфонд',
  dismantle_scrap_in: 'Разборка → утиль',
  repair_out: 'Ремонт: списано из ремфонда',
  repair_in: 'Ремонт: приход на склад цеха',
  assembly_consumption_out: 'Сборка: списание со склада',
  assembly_consumption_in: 'Сборка: приход на «в сборке»',
  assembly_return_out: 'Возврат: уход из «в сборке»',
  assembly_return_in_rework: 'Возврат → ремфонд (доработка)',
  assembly_return_in_scrap: 'Возврат → утиль',
};

/** Префикс сторно-движения (`STOCK_MOVEMENT_REVERSAL_PREFIX` v3). */
export const MOVEMENT_REVERSAL_PREFIX = 'reversal_';

/**
 * Тип движения человеку. Неизвестный код отдаётся прочерком, а не собой:
 * типы заводит сервер, клиент выпускается отдельно, и после серверного
 * релиза с новым типом в колонке печатался сырой код. Множество типов
 * закрытое, так что прочерк означает ровно «этот тип ещё не известен».
 */
export function movementTypeLabel(value: string | null | undefined): string {
  const key = String(value ?? '').trim();
  if (!key) return HUMAN_LABEL_DASH;
  const known = MOVEMENT_TYPE_LABELS[key];
  if (known) return known;
  if (key.startsWith(MOVEMENT_REVERSAL_PREFIX)) {
    const base = MOVEMENT_TYPE_LABELS[key.slice(MOVEMENT_REVERSAL_PREFIX.length)];
    return base ? `Сторно: ${base}` : HUMAN_LABEL_DASH;
  }
  return HUMAN_LABEL_DASH;
}

const WAREHOUSE_LOCATION_LABELS: Readonly<Record<string, string>> = {
  repair_fund: 'Ремонтный фонд',
  assembly_in_progress: 'В сборке',
  scrap: 'Утиль',
  default: 'Основной склад',
};

const WORKSHOP_WAREHOUSE_RE = /^workshop_([0-9a-zA-Z_-]+)$/;

/**
 * Подпись складской локации по её коду. Незнакомую локацию отдаём как есть:
 * подпись используется ключом группировки, и общая подпись отсутствия
 * схлопнула бы разные склады в одну строку.
 */
export function warehouseLocationLabel(
  warehouseId: string | null | undefined,
  workshopName?: string | null,
): string {
  const id = String(warehouseId ?? '').trim();
  if (!id) return HUMAN_LABEL_DASH;
  const known = WAREHOUSE_LOCATION_LABELS[id];
  if (known) return known;
  const workshopCode = WORKSHOP_WAREHOUSE_RE.exec(id)?.[1];
  if (workshopCode) {
    const trimmed = (workshopName ?? '').trim();
    return trimmed ? `Цех ${trimmed}` : `Цех ${workshopCode}`;
  }
  return id;
}

/**
 * Сноска о возможной неполноте журнала: порт отдаёт не больше предела
 * строк, и если он достигнут, счётчики и проверки верны только для
 * полученного фрагмента. `null` — строк заведомо меньше предела.
 */
export function rowLimitNote(rowCount: number, subject: string): string | null {
  if (rowCount < REPORT_ROW_LIMIT_DEFAULT) return null;
  return (
    `Порт отдал предельное число строк (${REPORT_ROW_LIMIT_DEFAULT}): ${subject} ` +
    'могли прийти не полностью. Счётчики и выводы верны только для полученного фрагмента.'
  );
}

// ── Зеркало карточки детали в номенклатуре (`spec_json` v3) ────────────────

/** Признак зеркала карточки детали в `spec_json` (`WAREHOUSE_NOMENCLATURE_SPEC_SOURCE_PART`). */
export const NOMENCLATURE_SPEC_SOURCE_PART = 'part';

/**
 * Спека позиции в плоскую форму. Исторически карточка сохраняла прежнюю спеку
 * под ключом `raw` (строкой) рядом с governance-полями, и признаки зеркала
 * (`source`, `partId`) оказывались вложенными. Поэтому читаем обе формы;
 * внешние поля важнее внутренних — они свежее.
 */
export function readNomenclatureSpec(
  specJson: string | null | undefined,
): Record<string, unknown> | null {
  const raw = String(specJson ?? '').trim();
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const outer = parsed as Record<string, unknown>;
  const nested = outer.raw;
  if (typeof nested === 'string' && nested.trim()) {
    try {
      const inner = JSON.parse(nested) as unknown;
      if (inner && typeof inner === 'object' && !Array.isArray(inner)) {
        // Внешние поля важнее внутренних: обёртка `raw` — это снимок прежней
        // спеки, а рядом лежат уже обновлённые governance-поля.
        const outerRest: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(outer)) {
          if (key !== 'raw') outerRest[key] = value;
        }
        return { ...(inner as Record<string, unknown>), ...outerRest };
      }
    } catch {
      // Вложенная спека — не JSON: читаем внешнюю как есть.
    }
  }
  return outer;
}

/**
 * id карточки детали, зеркалом которой является позиция; `null` — позиция не
 * зеркало детали или ссылка потеряна.
 */
export function partMirrorId(specJson: string | null | undefined): string | null {
  const spec = readNomenclatureSpec(specJson);
  if (!spec) return null;
  if (spec.source !== NOMENCLATURE_SPEC_SOURCE_PART) return null;
  const partId = typeof spec.partId === 'string' ? spec.partId.trim() : '';
  return partId || null;
}

// ── Подписи журнала движений ───────────────────────────────────────────────

/** Служебные «исполнители»: их пишет не человек, а сам клиент или веб-админка. */
export const SERVICE_PERFORMERS: Readonly<Record<string, string>> = {
  local: 'Локальный клиент',
  'web-admin': 'Веб-администратор',
};

/**
 * Логин → ФИО по карточкам сотрудников: в журнале оператору нужен человек, а не
 * учётка. Логин приводится к нижнему регистру — регистр в `performed_by` не
 * гарантирован.
 */
export function buildFullNameByLogin(
  employees: readonly { id: string; attrs?: Readonly<Record<string, unknown>> }[],
): ReadonlyMap<string, string> {
  const byLogin = new Map<string, string>();
  for (const employee of employees) {
    const attrs = employee.attrs ?? {};
    const login = String(attrs.login ?? '').trim().toLowerCase();
    if (!login) continue;
    const fullName = String(attrs.full_name ?? '').trim();
    byLogin.set(login, fullName || login);
  }
  return byLogin;
}

/**
 * Подпись исполнителя. Неизвестный логин остаётся видимым: прочерк в журнале
 * действий прячет след, а это хуже неудобной подписи.
 */
export function performerLabel(
  fullNameByLogin: ReadonlyMap<string, string>,
  performedBy: string | null | undefined,
): string {
  const login = String(performedBy ?? '').trim();
  if (!login) return HUMAN_LABEL_DASH;
  const known = fullNameByLogin.get(login.toLowerCase());
  if (known) return known;
  return SERVICE_PERFORMERS[login.toLowerCase()] ?? login;
}

/** Направление движения оператору; неизвестное значение — как есть. */
export function directionLabel(direction: string | null | undefined): string {
  const value = String(direction ?? '').trim();
  if (value === 'in') return 'Приход';
  if (value === 'out') return 'Расход';
  return value || HUMAN_LABEL_DASH;
}
