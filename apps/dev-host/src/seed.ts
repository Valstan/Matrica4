import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

/**
 * Демо-сид локального стенда Матрицы 4.
 *
 * Данные ВЫДУМАНЫЕ (не прод, не клиентские реплики) и детерминированные:
 * один и тот же `seed` даёт один и тот же набор. Схема повторяет то, что читает
 * порт отчётов: EAV-четвёрку v3 (`entity_types`, `entities`, `attribute_defs`,
 * `attribute_values`) и строгие таблицы из белого списка адаптера.
 *
 * Идентификаторы и ИНН — заведомо не настоящие: ИНН начинается с «00»
 * (несуществующий код региона), счета/ИГК — с буквенного префикса.
 */

/** Коды типов сущностей, которые читают отчёты модуля. */
export const DEMO_ENTITY_TYPES = [
  'employee',
  'product',
  'department',
  'tool',
  'part',
  'service',
  'counterparty',
  'customer',
  'contract',
  'engine',
  'part_engine_brand',
  'engine_brand',
] as const;

export type DemoEntityTypeCode = (typeof DEMO_ENTITY_TYPES)[number];

/** Строгие таблицы, которые оболочка разрешает порту читать. */
export const DEMO_ALLOWED_TABLES = [
  'directory_workshops',
  'erp_employee_children',
  'erp_gift_records',
  // Строгие таблицы договоров, контрагентов и платежей (форма v3: 0084 + 0104).
  'erp_contracts',
  'erp_counterparties',
  'erp_contract_payment_slots',
  'erp_contract_payments',
  // Склад: журнал движений, остатки, номенклатура и справочник локаций (форма v3).
  'erp_reg_stock_movements',
  'erp_reg_stock_balance',
  'erp_nomenclature',
  'warehouse_locations',
] as const;

export interface SeedOptions {
  /** Зерно генератора (детерминизм). */
  seed?: number;
  /** «Сейчас» для дат (по умолчанию — текущее время). */
  now?: number;
  /** Множитель объёма: 1 — базовый набор, 5 — в пять раз больше. */
  scale?: number;
}

export interface SeedStats {
  entityTypes: number;
  entities: number;
  attributeValues: number;
  workshops: number;
  children: number;
  gifts: number;
  /** Слоты платежей в строгой таблице `erp_contract_payment_slots`. */
  paymentSlots: number;
  /** Строки платежей в строгой таблице `erp_contract_payments`. */
  payments: number;
  /** Позиции номенклатуры в строгой таблице `erp_nomenclature`. */
  nomenclature: number;
  /** Складские локации в справочнике `warehouse_locations`. */
  warehouseLocations: number;
  /** Записи журнала складских движений `erp_reg_stock_movements`. */
  stockMovements: number;
  /** Строки остатков `erp_reg_stock_balance` (номенклатура и карточки деталей). */
  stockBalances: number;
}

/** ISO-дата `yyyy-mm-dd` из epoch ms — форма колонки `erp_contract_payments.date`. */
function isoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

const DAY_MS = 86_400_000;

/** Флаги статусов двигателя (как в v3 и в `shared.ts` модуля отчётов). */
const ENGINE_STATUS_CODES = [
  'status_storage_received',
  'status_repair_started',
  'status_repaired',
  'status_customer_sent',
  'status_customer_accepted',
  'status_rework_sent',
  'status_rejected',
  'status_scrap_confirmed',
] as const;

/** Системные складские локации v3: тип `system`, код — канонический идентификатор. */
const SYSTEM_WAREHOUSE_LOCATIONS = [
  ['loc-default', 'default', 'Основной склад'],
  ['loc-repair-fund', 'repair_fund', 'Ремонтный фонд'],
  ['loc-assembly', 'assembly_in_progress', 'В сборке'],
  ['loc-scrap', 'scrap', 'Утиль'],
] as const;

const DEFECT_REASONS = [
  'Трещина корпуса',
  'Задир вкладышей',
  'Несоответствие ремонтным размерам',
  'Брак литья',
  'Повреждение при транспортировке',
] as const;

interface MovementRecipe {
  movementType: string;
  direction: 'in' | 'out';
  location: 'default' | 'repair_fund' | 'assembly' | 'scrap' | 'workshop';
  withEngine: boolean;
  withReason: boolean;
}

/** Сценарии движений: `repair_in` и `assembly_consumption_out` идут по цехам. */
const MOVEMENT_RECIPES: readonly MovementRecipe[] = [
  { movementType: 'receipt', direction: 'in', location: 'default', withEngine: false, withReason: false },
  { movementType: 'issue', direction: 'out', location: 'default', withEngine: false, withReason: false },
  { movementType: 'repair_out', direction: 'out', location: 'repair_fund', withEngine: true, withReason: false },
  { movementType: 'repair_in', direction: 'in', location: 'workshop', withEngine: false, withReason: false },
  { movementType: 'repair_in', direction: 'in', location: 'workshop', withEngine: false, withReason: false },
  { movementType: 'assembly_consumption_out', direction: 'out', location: 'workshop', withEngine: true, withReason: false },
  { movementType: 'assembly_consumption_in', direction: 'in', location: 'assembly', withEngine: true, withReason: false },
  { movementType: 'assembly_return_in_rework', direction: 'in', location: 'repair_fund', withEngine: true, withReason: true },
  { movementType: 'assembly_return_in_scrap', direction: 'in', location: 'scrap', withEngine: true, withReason: true },
  { movementType: 'writeoff', direction: 'out', location: 'default', withEngine: false, withReason: true },
];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(items: readonly T[], rnd: () => number): T {
  const item = items[Math.floor(rnd() * items.length)];
  if (item === undefined) throw new Error('seed: пустой пул значений');
  return item;
}

function int(rnd: () => number, min: number, max: number): number {
  return min + Math.floor(rnd() * (max - min + 1));
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

/** Женская форма фамилии (Иванов → Иванова, Ильин → Ильина). */
function femaleSurname(surname: string): string {
  return /(ов|ев|ёв|ин)$/.test(surname) ? `${surname}а` : surname;
}

/** Мужская основа фамилии (Иванова → Иванов) — для детей сотрудниц. */
function baseSurname(surname: string): string {
  return /(ова|ева|ёва|ина)$/.test(surname) ? surname.slice(0, -1) : surname;
}

/** Создаёт схему стенда; таблицы пересоздаются, чтобы повторный сид был чистым. */
export function createDemoSchema(db: DatabaseSync): void {
  db.exec(`
    DROP TABLE IF EXISTS attribute_values;
    DROP TABLE IF EXISTS attribute_defs;
    DROP TABLE IF EXISTS entities;
    DROP TABLE IF EXISTS entity_types;
    DROP TABLE IF EXISTS directory_workshops;
    DROP TABLE IF EXISTS erp_employee_children;
    DROP TABLE IF EXISTS erp_gift_records;
    DROP TABLE IF EXISTS erp_contract_payments;
    DROP TABLE IF EXISTS erp_contract_payment_slots;
    DROP TABLE IF EXISTS erp_contracts;
    DROP TABLE IF EXISTS erp_counterparties;
    DROP TABLE IF EXISTS erp_reg_stock_movements;
    DROP TABLE IF EXISTS erp_reg_stock_balance;
    DROP TABLE IF EXISTS erp_nomenclature;
    DROP TABLE IF EXISTS warehouse_locations;

    CREATE TABLE entity_types (id TEXT PRIMARY KEY, code TEXT, name TEXT, deleted_at INTEGER);
    CREATE TABLE entities (id TEXT PRIMARY KEY, type_id TEXT, created_at INTEGER, updated_at INTEGER, deleted_at INTEGER);
    CREATE TABLE attribute_defs (id TEXT PRIMARY KEY, entity_type_id TEXT, code TEXT, deleted_at INTEGER);
    CREATE TABLE attribute_values (id TEXT PRIMARY KEY, entity_id TEXT, attribute_def_id TEXT, value_json TEXT, deleted_at INTEGER);
    CREATE TABLE directory_workshops (id TEXT PRIMARY KEY, code TEXT, name TEXT, is_active INTEGER, display_order INTEGER, deleted_at INTEGER);
    CREATE TABLE erp_employee_children (id TEXT PRIMARY KEY, employee_id TEXT, full_name TEXT, birth_date INTEGER, gender TEXT, tags_json TEXT, deleted_at INTEGER);
    CREATE TABLE erp_gift_records (id TEXT PRIMARY KEY, recipient_child_id TEXT, given_at INTEGER, deleted_at INTEGER);

    -- Строгие таблицы v3 (колонки и служебные поля синка — как в 0084/0102/0104).
    CREATE TABLE erp_counterparties (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, short_name TEXT, inn TEXT, kpp TEXT,
      address TEXT, email TEXT, phone TEXT, engine_kind TEXT,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER,
      sync_status TEXT NOT NULL DEFAULT 'synced', last_server_seq INTEGER
    );
    CREATE TABLE erp_contracts (
      id TEXT PRIMARY KEY, number TEXT, internal_number TEXT, goz_name TEXT, goz_igk TEXT,
      goz_separate_account_number TEXT, goz_separate_account_bank TEXT, goz_separate_account TEXT,
      signed_at INTEGER, due_at INTEGER, customer_id TEXT, comment TEXT,
      sections_json TEXT, execution_parts_json TEXT, payments_json TEXT,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER,
      sync_status TEXT NOT NULL DEFAULT 'synced', last_server_seq INTEGER
    );
    CREATE TABLE erp_contract_payment_slots (
      id TEXT PRIMARY KEY, contract_id TEXT NOT NULL, section_key TEXT NOT NULL,
      engine_brand_id TEXT, engine_id TEXT, contract_price_kop INTEGER,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER,
      sync_status TEXT NOT NULL DEFAULT 'synced', last_server_seq INTEGER
    );
    CREATE TABLE erp_contract_payments (
      id TEXT PRIMARY KEY, slot_id TEXT NOT NULL, date TEXT NOT NULL, amount_kop INTEGER NOT NULL,
      kind TEXT NOT NULL, note TEXT, countdown_start INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER,
      sync_status TEXT NOT NULL DEFAULT 'synced', last_server_seq INTEGER
    );

    -- Склад v3: справочник локаций (реплика), номенклатура и журнал движений.
    -- У журнала движений soft-delete нет: колонки deleted_at в схеме v3 не заводилось.
    CREATE TABLE warehouse_locations (
      id TEXT PRIMARY KEY, type TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL,
      workshop_id TEXT, is_active INTEGER NOT NULL DEFAULT 1, sort_order INTEGER NOT NULL DEFAULT 0,
      metadata_json TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      last_server_seq INTEGER, deleted_at INTEGER, sync_status TEXT NOT NULL DEFAULT 'synced'
    );
    CREATE TABLE erp_nomenclature (
      id TEXT PRIMARY KEY, code TEXT NOT NULL, sku TEXT, name TEXT NOT NULL,
      item_type TEXT NOT NULL DEFAULT 'material', category TEXT, directory_kind TEXT,
      directory_ref_id TEXT, group_id TEXT, unit_id TEXT, barcode TEXT,
      min_stock INTEGER, max_stock INTEGER, default_brand_id TEXT,
      is_serial_tracked INTEGER NOT NULL DEFAULT 0, default_warehouse_id TEXT,
      spec_json TEXT, parent_nomenclature_id TEXT, certificate TEXT,
      is_active INTEGER NOT NULL DEFAULT 1, sync_status TEXT NOT NULL DEFAULT 'synced',
      last_server_seq INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      deleted_at INTEGER
    );
    CREATE TABLE erp_reg_stock_movements (
      id TEXT PRIMARY KEY, nomenclature_id TEXT NOT NULL, warehouse_location_id TEXT,
      document_header_id TEXT, movement_type TEXT NOT NULL, qty INTEGER NOT NULL DEFAULT 0,
      direction TEXT NOT NULL, engine_id TEXT, counterparty_id TEXT, reason TEXT,
      performed_at INTEGER NOT NULL, performed_by TEXT, prev_hash TEXT, self_hash TEXT,
      created_at INTEGER NOT NULL
    );
    -- Остатки: строка несёт либо номенклатуру, либо карточку детали, либо оба
    -- указателя. Soft-delete у таблицы нет; уникальность — по (указатель, склад).
    CREATE TABLE erp_reg_stock_balance (
      id TEXT PRIMARY KEY, nomenclature_id TEXT, part_card_id TEXT,
      warehouse_location_id TEXT, qty INTEGER NOT NULL DEFAULT 0,
      reserved_qty INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL
    );
  `);
}

/** Писатель EAV: типы, определения атрибутов, сущности и значения. */
class DemoWriter {
  private readonly typeIds = new Map<string, string>();
  private readonly defIds = new Map<string, string>();
  private valueSeq = 0;
  private entitySeq = 0;

  entities = 0;
  values = 0;

  private readonly insertType: ReturnType<DatabaseSync['prepare']>;
  private readonly insertDef: ReturnType<DatabaseSync['prepare']>;
  private readonly insertEntity: ReturnType<DatabaseSync['prepare']>;
  private readonly insertValue: ReturnType<DatabaseSync['prepare']>;

  constructor(db: DatabaseSync) {
    this.insertType = db.prepare(
      'INSERT INTO entity_types (id, code, name, deleted_at) VALUES (?, ?, ?, NULL)',
    );
    this.insertDef = db.prepare(
      'INSERT INTO attribute_defs (id, entity_type_id, code, deleted_at) VALUES (?, ?, ?, NULL)',
    );
    this.insertEntity = db.prepare(
      'INSERT INTO entities (id, type_id, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, NULL)',
    );
    this.insertValue = db.prepare(
      'INSERT INTO attribute_values (id, entity_id, attribute_def_id, value_json, deleted_at) VALUES (?, ?, ?, ?, NULL)',
    );
  }

  typeId(code: string): string {
    const known = this.typeIds.get(code);
    if (known) return known;
    const id = `type-${code}`;
    this.typeIds.set(code, id);
    this.insertType.run(id, code, code);
    return id;
  }

  private defId(typeCode: string, attrCode: string): string {
    const key = `${typeCode}:${attrCode}`;
    const known = this.defIds.get(key);
    if (known) return known;
    const id = `def-${typeCode}-${attrCode}`;
    this.defIds.set(key, id);
    this.insertDef.run(id, this.typeId(typeCode), attrCode);
    return id;
  }

  entity(id: string, typeCode: string, createdAt: number): void {
    this.insertEntity.run(id, this.typeId(typeCode), createdAt, createdAt);
    this.entitySeq += 1;
    this.entities = this.entitySeq;
  }

  attr(entityId: string, typeCode: string, attrCode: string, value: unknown): void {
    this.valueSeq += 1;
    this.values = this.valueSeq;
    this.insertValue.run(`val-${this.valueSeq}`, entityId, this.defId(typeCode, attrCode), JSON.stringify(value));
  }

  get typeCount(): number {
    return this.typeIds.size;
  }
}

const LAST_NAMES = [
  'Иванов', 'Петров', 'Сидоров', 'Кузнецов', 'Смирнов', 'Попов', 'Соколов', 'Лебедев',
  'Козлов', 'Новиков', 'Морозов', 'Волков', 'Соловьёв', 'Васильев', 'Зайцев', 'Павлов',
  'Семёнов', 'Голубев', 'Виноградов', 'Богданов', 'Воробьёв', 'Фёдоров', 'Михайлов',
  'Беляев', 'Тарасов', 'Белов', 'Комаров', 'Орлов', 'Киселёв', 'Макаров', 'Андреев',
  'Ковалёв', 'Ильин', 'Гусев', 'Титов', 'Кузьмин', 'Кудрявцев', 'Баранов', 'Филиппов',
  'Давыдов',
] as const;

const MALE_FIRST = [
  'Иван', 'Пётр', 'Алексей', 'Дмитрий', 'Сергей', 'Андрей', 'Николай', 'Александр',
  'Максим', 'Евгений', 'Виктор', 'Олег', 'Игорь', 'Роман', 'Денис', 'Павел', 'Артём',
  'Кирилл', 'Владимир', 'Михаил',
] as const;

const MALE_MIDDLE = [
  'Иванович', 'Петрович', 'Алексеевич', 'Дмитриевич', 'Сергеевич', 'Андреевич',
  'Николаевич', 'Александрович', 'Максимович', 'Евгеньевич',
] as const;

const FEMALE_FIRST = [
  'Анна', 'Мария', 'Елена', 'Ольга', 'Наталья', 'Ирина', 'Светлана', 'Татьяна',
  'Екатерина', 'Юлия',
] as const;

const FEMALE_MIDDLE = [
  'Ивановна', 'Петровна', 'Алексеевна', 'Дмитриевна', 'Сергеевна', 'Андреевна',
  'Николаевна', 'Александровна', 'Максимовна', 'Евгеньевна',
] as const;

const POSITIONS = [
  'Двигателист', 'Технолог', 'Мастер участка', 'Слесарь-моторист', 'Токарь', 'Сварщик',
  'Кладовщик', 'Табельщик', 'Инженер ПЭО', 'Специалист снабжения', 'Контролёр ОТК',
  'Бухгалтер', 'Начальник цеха', 'Заместитель начальника цеха', 'Системный администратор',
] as const;

const DEPARTMENTS = [
  ['D-01', 'Администрация'],
  ['D-02', 'Бухгалтерия'],
  ['D-03', 'Планово-экономический отдел'],
  ['D-04', 'Отдел снабжения'],
  ['D-05', 'Конструкторский отдел'],
  ['D-06', 'Отдел технического контроля'],
  ['D-07', 'Отдел кадров'],
  ['D-08', 'Склад'],
  ['D-09', 'Транспортный участок'],
  ['D-10', 'Отдел информатизации'],
] as const;

const WORKSHOPS = [
  ['W-01', 'Цех № 1 — разборка'],
  ['W-02', 'Цех № 2 — ремонт'],
  ['W-03', 'Цех № 3 — сборка'],
  ['W-04', 'Цех № 4 — испытания'],
  ['W-05', 'Цех № 5 — складской'],
  ['W-06', 'Цех № 6 — вспомогательный'],
] as const;

const ENGINE_BRANDS = [
  'ЯМЗ-238', 'ЯМЗ-240', 'ЯМЗ-534', 'КАМАЗ-740', 'ММЗ Д-243', 'АМЗ А-01', 'УМЗ-421',
  'ЗМЗ-405', 'ВМТЗ Д-130', 'Д-260', 'А-41', 'Cummins ISF',
] as const;

const PRODUCT_NOUNS = [
  'Антифриз', 'Масло моторное', 'Фильтр масляный', 'Фильтр воздушный', 'Свеча зажигания',
  'Ремень генератора', 'Прокладка ГБЦ', 'Сальник коленвала', 'Подшипник', 'Шатун', 'Поршень',
  'Гильза цилиндра', 'Клапан', 'Пружина клапана', 'Распылитель форсунки', 'Форсунка', 'ТНВД',
  'Турбокомпрессор', 'Радиатор', 'Патрубок', 'Шланг', 'Хомут', 'Болт', 'Гайка', 'Шпилька',
  'Втулка', 'Кольцо уплотнительное', 'Манжета', 'Жгут проводки', 'Датчик давления',
] as const;

const PRODUCT_MODIFIERS = [
  'ЯМЗ', 'КАМАЗ', 'ММЗ', 'АМЗ', 'УМЗ', 'ЗМЗ', 'Д-260', 'А-41', 'ISF', 'универсальный',
] as const;

const UNITS = ['шт', 'л', 'кг', 'компл', 'м'] as const;

const SERVICE_NOUNS = [
  'Замена масла', 'Замена фильтров', 'Регулировка клапанов', 'Расточка блока',
  'Хонингование цилиндров', 'Шлифовка коленвала', 'Замена гильз', 'Ремонт ТНВД',
  'Ремонт турбокомпрессора', 'Диагностика двигателя', 'Испытание на стенде', 'Мойка деталей',
  'Пескоструйная обработка', 'Наплавка шеек', 'Балансировка коленвала',
  'Замена поршневой группы', 'Ремонт головки блока', 'Опрессовка головки', 'Замена сальников',
  'Регулировка ТНВД',
] as const;

const SERVICE_UNITS = ['усл', 'шт', 'компл', 'нормо-час'] as const;

const TOOL_NOUNS = [
  'Головка торцевая', 'Ключ динамометрический', 'Съёмник подшипников', 'Пресс гидравлический',
  'Микрометр', 'Нутромер', 'Индикатор часовой', 'Молоток слесарный', 'Набор щупов',
  'Стенд для разборки', 'Тележка инструментальная', 'Пневмогайковёрт', 'Дрель',
  'Шлифмашинка', 'Сварочный аппарат',
] as const;

const RETIRE_REASONS = ['Износ', 'Поломка', 'Списание по сроку', 'Утеря'] as const;

const COUNTERPARTY_NAMES = [
  'Ромашка', 'Василёк', 'Клевер', 'Рябина', 'Берёза', 'Сосна', 'Ель', 'Клён', 'Дуб', 'Липа',
  'Ясень', 'Тополь', 'Ива', 'Ольха', 'Пихта', 'Кедр', 'Можжевельник', 'Вереск', 'Лютик',
  'Мак', 'Гвоздика', 'Пион', 'Тюльпан', 'Нарцисс', 'Астра', 'Георгин', 'Флокс', 'Ирис',
  'Ландыш', 'Незабудка', 'Василиса', 'Алёнушка', 'Богатырь', 'Сокол', 'Беркут', 'Орлан',
  'Чайка', 'Буревестник', 'Альбатрос', 'Корсар',
] as const;

const COUNTERPARTY_FORMS = ['ООО', 'АО', 'ПАО', 'ИП'] as const;

const CHILD_FIRST_MALE = ['Иван', 'Пётр', 'Алексей', 'Дмитрий', 'Сергей', 'Максим', 'Артём', 'Кирилл'] as const;
const CHILD_FIRST_FEMALE = ['Анна', 'Мария', 'Елена', 'Ольга', 'Наталья', 'Ирина', 'Светлана', 'Юлия'] as const;

/**
 * Наполняет базу стенда выдуманными данными.
 * Возвращает счётчики — их печатает CLI и проверяют тесты.
 */
export function seedDemoData(db: DatabaseSync, options: SeedOptions = {}): SeedStats {
  const rnd = mulberry32(options.seed ?? 20261224);
  const now = options.now ?? Date.now();
  const scale = Math.max(0.2, options.scale ?? 1);
  const count = (base: number): number => Math.max(1, Math.round(base * scale));

  createDemoSchema(db);
  const w = new DemoWriter(db);

  const insertWorkshop = db.prepare(
    'INSERT INTO directory_workshops (id, code, name, is_active, display_order, deleted_at) VALUES (?, ?, ?, ?, ?, NULL)',
  );
  const insertChild = db.prepare(
    'INSERT INTO erp_employee_children (id, employee_id, full_name, birth_date, gender, tags_json, deleted_at) VALUES (?, ?, ?, ?, ?, ?, NULL)',
  );
  const insertGift = db.prepare(
    'INSERT INTO erp_gift_records (id, recipient_child_id, given_at, deleted_at) VALUES (?, ?, ?, NULL)',
  );
  const insertCounterparty = db.prepare(
    `INSERT INTO erp_counterparties (id, name, inn, created_at, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, NULL)`,
  );
  const insertContract = db.prepare(
    `INSERT INTO erp_contracts (
       id, number, internal_number, goz_igk, goz_separate_account_number,
       signed_at, due_at, customer_id, sections_json, created_at, updated_at, deleted_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
  );
  const insertSlot = db.prepare(
    `INSERT INTO erp_contract_payment_slots (
       id, contract_id, section_key, engine_brand_id, contract_price_kop,
       created_at, updated_at, deleted_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
  );
  const insertPayment = db.prepare(
    `INSERT INTO erp_contract_payments (
       id, slot_id, date, amount_kop, kind, note, countdown_start,
       created_at, updated_at, deleted_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
  );
  const insertLocation = db.prepare(
    `INSERT INTO warehouse_locations (
       id, type, code, name, workshop_id, is_active, sort_order,
       created_at, updated_at, deleted_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
  );
  const insertNomenclature = db.prepare(
    `INSERT INTO erp_nomenclature (
       id, code, name, spec_json, item_type, category, is_active, created_at, updated_at, deleted_at
     ) VALUES (?, ?, ?, ?, 'material', 'part', 1, ?, ?, NULL)`,
  );
  const insertBalance = db.prepare(
    `INSERT INTO erp_reg_stock_balance (
       id, nomenclature_id, part_card_id, warehouse_location_id, qty, reserved_qty, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertMovement = db.prepare(
    `INSERT INTO erp_reg_stock_movements (
       id, nomenclature_id, warehouse_location_id, document_header_id, movement_type,
       qty, direction, engine_id, counterparty_id, reason, performed_at, performed_by,
       prev_hash, self_hash, created_at
     ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)`,
  );

  // ── Цеха (строгий справочник) ──────────────────────────────────────────────
  const workshopIds: string[] = [];
  WORKSHOPS.forEach(([code, name], index) => {
    const id = `ws-${pad(index + 1, 2)}`;
    workshopIds.push(id);
    // Последний цех неактивен — чтобы фильтр «неактивные» был не пустым.
    insertWorkshop.run(id, code, name, index === WORKSHOPS.length - 1 ? 0 : 1, index + 1);
  });

  // ── Подразделения (EAV `department`) ──────────────────────────────────────
  const departmentIds: string[] = [];
  const departmentNames = new Map<string, string>();
  DEPARTMENTS.forEach(([code, name], index) => {
    const id = `dep-${pad(index + 1, 2)}`;
    departmentIds.push(id);
    departmentNames.set(id, name);
    w.entity(id, 'department', now - 1000 * DAY_MS);
    w.attr(id, 'department', 'name', name);
    w.attr(id, 'department', 'code', code);
  });

  // ── Сотрудники ────────────────────────────────────────────────────────────
  const employeeIds: string[] = [];
  const employeeLogins: string[] = [];
  const employeeSurnames = new Map<string, string>();
  const employeesTotal = count(60);
  for (let i = 1; i <= employeesTotal; i += 1) {
    const id = `emp-${pad(i, 3)}`;
    const female = rnd() < 0.35;
    const last = female ? femaleSurname(pick(LAST_NAMES, rnd)) : pick(LAST_NAMES, rnd);
    employeeSurnames.set(id, last);
    const first = female ? pick(FEMALE_FIRST, rnd) : pick(MALE_FIRST, rnd);
    const middle = female ? pick(FEMALE_MIDDLE, rnd) : pick(MALE_MIDDLE, rnd);
    const fullName = `${last} ${first} ${middle}`;
    const departmentId = pick(departmentIds, rnd);
    const statusRoll = rnd();
    const status =
      statusRoll < 0.72 ? 'работает'
      : statusRoll < 0.86 ? 'уволен'
      : statusRoll < 0.94 ? 'в декрете'
      : 'на лечении';
    const hiredAt = now - int(rnd, 200, 2500) * DAY_MS;

    employeeIds.push(id);
    w.entity(id, 'employee', hiredAt);
    w.attr(id, 'employee', 'full_name', fullName);
    // Логин нужен журналу движений: `performed_by` хранит учётку, а оператору
    // показывают ФИО.
    const login = `user${pad(i, 3)}`;
    employeeLogins.push(login);
    w.attr(id, 'employee', 'login', login);
    w.attr(id, 'employee', 'personnel_number', `ТАБ-${pad(i, 4)}`);
    w.attr(id, 'employee', 'role', pick(POSITIONS, rnd));
    w.attr(id, 'employee', 'department', departmentNames.get(departmentId) ?? '');
    w.attr(id, 'employee', 'department_id', departmentId);
    // Часть сотрудников привязана к цеху — отчёт «Структура предприятия» считает по нему.
    if (rnd() < 0.55) w.attr(id, 'employee', 'workshop_id', pick(workshopIds, rnd));
    w.attr(id, 'employee', 'employment_status', status);
    if (status === 'уволен') {
      w.attr(id, 'employee', 'termination_date', hiredAt + int(rnd, 30, 900) * DAY_MS);
    }
  }

  // ── Товары (каталог) ──────────────────────────────────────────────────────
  const productsTotal = count(80);
  for (let i = 1; i <= productsTotal; i += 1) {
    const id = `prod-${pad(i, 3)}`;
    w.entity(id, 'product', now - 500 * DAY_MS);
    w.attr(id, 'product', 'name', `${pick(PRODUCT_NOUNS, rnd)} ${pick(PRODUCT_MODIFIERS, rnd)}`);
    w.attr(id, 'product', 'article', `АРТ-${pad(i, 4)}`);
    w.attr(id, 'product', 'unit', pick(UNITS, rnd));
    w.attr(id, 'product', 'price', int(rnd, 15, 4500) * 10);
  }

  // ── Контрагенты и заказчики ───────────────────────────────────────────────
  const counterpartyIds: string[] = [];
  const counterpartiesTotal = count(40);
  for (let i = 1; i <= counterpartiesTotal; i += 1) {
    const id = `cp-${pad(i, 3)}`;
    counterpartyIds.push(id);
    const name = `${pick(COUNTERPARTY_FORMS, rnd)} «${pick(COUNTERPARTY_NAMES, rnd)}»`;
    // «00» — несуществующий код региона: ИНН заведомо выдуманный.
    const inn = `00${pad(int(rnd, 1, 99_999_999), 8)}`;
    w.entity(id, 'counterparty', now - 900 * DAY_MS);
    w.attr(id, 'counterparty', 'name', name);
    w.attr(id, 'counterparty', 'inn', inn);
    insertCounterparty.run(id, name, inn, now - 900 * DAY_MS, now - 900 * DAY_MS);
  }
  const customerIds: string[] = [];
  const customersTotal = count(8);
  for (let i = 1; i <= customersTotal; i += 1) {
    const id = `cust-${pad(i, 2)}`;
    customerIds.push(id);
    const name = `Заказчик «${pick(COUNTERPARTY_NAMES, rnd)}»`;
    const inn = `00${pad(int(rnd, 1, 99_999_999), 8)}`;
    w.entity(id, 'customer', now - 700 * DAY_MS);
    w.attr(id, 'customer', 'name', name);
    w.attr(id, 'customer', 'inn', inn);
    insertCounterparty.run(id, name, inn, now - 700 * DAY_MS, now - 700 * DAY_MS);
  }

  // ── Марки двигателей ──────────────────────────────────────────────────────
  const brandIds: string[] = [];
  ENGINE_BRANDS.forEach((name, index) => {
    const id = `brand-${pad(index + 1, 2)}`;
    brandIds.push(id);
    w.entity(id, 'engine_brand', now - 1200 * DAY_MS);
    w.attr(id, 'engine_brand', 'name', name);
  });

  // ── Детали и привязки к маркам ────────────────────────────────────────────
  const partIds: string[] = [];
  const partArticles = new Map<string, string>();
  const partsTotal = count(150);
  for (let i = 1; i <= partsTotal; i += 1) {
    const id = `part-${pad(i, 3)}`;
    partIds.push(id);
    w.entity(id, 'part', now - 600 * DAY_MS);
    w.attr(id, 'part', 'name', `${pick(PRODUCT_NOUNS, rnd)} ${pick(PRODUCT_MODIFIERS, rnd)}`);
    const article = `ДТ-${pad(i, 4)}`;
    partArticles.set(id, article);
    w.attr(id, 'part', 'article', article);
    w.attr(id, 'part', 'supplier_id', pick(counterpartyIds, rnd));
    w.attr(id, 'part', 'assembly_unit_number', `СБ-${pad(int(rnd, 1, 40), 2)}`);
    // Вторая ветка отчёта: марки и количества прямо в карточке детали.
    if (rnd() < 0.4) {
      const brands = new Set<string>();
      const brandsCount = int(rnd, 1, 3);
      for (let b = 0; b < brandsCount; b += 1) brands.add(pick(brandIds, rnd));
      const brandList = [...brands];
      const qtyMap: Record<string, number> = {};
      for (const brand of brandList) qtyMap[brand] = int(rnd, 1, 8);
      w.attr(id, 'part', 'engine_brand_ids', brandList);
      w.attr(id, 'part', 'engine_brand_qty_map', qtyMap);
    }
  }
  const linksTotal = count(300);
  for (let i = 1; i <= linksTotal; i += 1) {
    const id = `link-${pad(i, 4)}`;
    w.entity(id, 'part_engine_brand', now - 400 * DAY_MS);
    w.attr(id, 'part_engine_brand', 'part_id', pick(partIds, rnd));
    w.attr(id, 'part_engine_brand', 'engine_brand_id', pick(brandIds, rnd));
    w.attr(id, 'part_engine_brand', 'assembly_unit_number', `СБ-${pad(int(rnd, 1, 40), 2)}`);
    w.attr(id, 'part_engine_brand', 'quantity', int(rnd, 1, 12));
  }

  // ── Услуги ────────────────────────────────────────────────────────────────
  const servicesTotal = count(60);
  for (let i = 1; i <= servicesTotal; i += 1) {
    const id = `svc-${pad(i, 3)}`;
    w.entity(id, 'service', now - 500 * DAY_MS);
    w.attr(id, 'service', 'name', `${pick(SERVICE_NOUNS, rnd)} (${pick(ENGINE_BRANDS, rnd)})`);
    w.attr(id, 'service', 'unit', pick(SERVICE_UNITS, rnd));
    w.attr(id, 'service', 'price', int(rnd, 50, 400) * 100);
    const linked: string[] = [];
    const linkedCount = rnd() < 0.3 ? 0 : int(rnd, 1, 3);
    for (let p = 0; p < linkedCount; p += 1) linked.push(pick(partIds, rnd));
    if (linked.length > 0) w.attr(id, 'service', 'part_ids', [...new Set(linked)]);
  }

  // ── Инструмент ────────────────────────────────────────────────────────────
  const toolsTotal = count(90);
  for (let i = 1; i <= toolsTotal; i += 1) {
    const id = `tool-${pad(i, 3)}`;
    const receivedAt = now - int(rnd, 30, 1500) * DAY_MS;
    w.entity(id, 'tool', receivedAt);
    w.attr(id, 'tool', 'name', `${pick(TOOL_NOUNS, rnd)} ${int(rnd, 8, 32)} мм`);
    w.attr(id, 'tool', 'tool_number', `ИН-${pad(i, 4)}`);
    w.attr(id, 'tool', 'serial_number', `SN-${pad(int(rnd, 1, 999_999), 6)}`);
    w.attr(id, 'tool', 'department_id', pick(departmentIds, rnd));
    w.attr(id, 'tool', 'received_at', receivedAt);
    if (rnd() < 0.15) {
      w.attr(id, 'tool', 'retired_at', receivedAt + int(rnd, 30, 900) * DAY_MS);
      w.attr(id, 'tool', 'retire_reason', pick(RETIRE_REASONS, rnd));
    }
  }

  // ── Договоры ──────────────────────────────────────────────────────────────
  const contractIds: string[] = [];
  const contractsTotal = count(30);
  let paymentSlots = 0;
  let payments = 0;
  for (let i = 1; i <= contractsTotal; i += 1) {
    const id = `contract-${pad(i, 3)}`;
    contractIds.push(id);
    const military = rnd() < 0.65;
    const signedAt = now - int(rnd, 30, 1100) * DAY_MS;
    const dueAt = signedAt + int(rnd, 180, 700) * DAY_MS;
    const signedYear = new Date(signedAt).getFullYear() % 100;
    const number = `${int(rnd, 100, 999)}/${military ? 'ГОЗ' : 'РМЗ'}-${signedYear}`;
    const internalNumber = `ВН-${1000 + i}`;
    const customerId = rnd() < 0.2 ? pick(customerIds, rnd) : pick(counterpartyIds, rnd);

    const engineBrands: Array<{ engineBrandId: string; qty: number; unitPrice: number }> = [];
    const brandsCount = int(rnd, 1, 3);
    for (let b = 0; b < brandsCount; b += 1) {
      engineBrands.push({
        engineBrandId: pick(brandIds, rnd),
        qty: int(rnd, 1, 12),
        unitPrice: int(rnd, 150, 900) * 1000,
      });
    }
    const parts: Array<{ qty: number; unitPrice: number }> = [];
    if (rnd() < 0.35) parts.push({ qty: int(rnd, 1, 20), unitPrice: int(rnd, 5, 120) * 1000 });

    const addons: Array<Record<string, unknown>> = [];
    if (rnd() < 0.3) {
      addons.push({
        number: `ДС-${int(rnd, 1, 99)}`,
        signedAt: signedAt + int(rnd, 30, 300) * DAY_MS,
        dueAt: dueAt + int(rnd, 0, 240) * DAY_MS,
        engineBrands: [
          {
            engineBrandId: pick(brandIds, rnd),
            qty: int(rnd, 1, 6),
            unitPrice: int(rnd, 150, 900) * 1000,
          },
        ],
        parts: [],
      });
    }

    const sections = {
      primary: {
        number,
        signedAt,
        dueAt,
        internalNumber,
        customerId,
        kind: military ? 'military' : 'civil',
        engineBrands,
        parts,
      },
      addons,
    };

    const igk = military && rnd() < 0.8 ? `ИГК-${pad(int(rnd, 1, 99_999_999), 8)}` : '';
    const separateAccount = rnd() < 0.65 ? `ОТД-СЧ-${pad(int(rnd, 1, 9999), 4)}` : '';

    w.entity(id, 'contract', signedAt);
    w.attr(id, 'contract', 'number', number);
    w.attr(id, 'contract', 'internal_number', internalNumber);
    w.attr(id, 'contract', 'contract_sections', sections);
    if (igk) w.attr(id, 'contract', 'igk', igk);
    if (separateAccount) w.attr(id, 'contract', 'separate_account', separateAccount);

    // Строгое зеркало договора (как `erp_contracts` v3): EAV остаётся, но
    // читатели отчётов v4 идут сюда.
    insertContract.run(
      id,
      number,
      internalNumber,
      igk || null,
      separateAccount || null,
      signedAt,
      dueAt,
      customerId,
      JSON.stringify(sections),
      signedAt,
      signedAt,
    );

    // Платежи: слот на каждую марку раздела, аванс и (не всегда) окончательный расчёт.
    const slotLines: Array<{ sectionKey: string; brandId: string; qty: number; unitPrice: number }> = [
      ...engineBrands.map((brand) => ({
        sectionKey: 'primary',
        brandId: brand.engineBrandId,
        qty: brand.qty,
        unitPrice: brand.unitPrice,
      })),
      ...addons.flatMap((addon, index) => {
        const brands = (addon.engineBrands ?? []) as Array<{
          engineBrandId: string;
          qty: number;
          unitPrice: number;
        }>;
        return brands.map((brand) => ({
          sectionKey: `ДС ${index + 1}`,
          brandId: brand.engineBrandId,
          qty: brand.qty,
          unitPrice: brand.unitPrice,
        }));
      }),
    ];

    slotLines.forEach((line, index) => {
      const slotId = `slot-${pad(i, 3)}-${index + 1}`;
      // `contract_price_kop` — цена двигателя по контракту в копейках (как в v3).
      const priceKop = Math.round(line.unitPrice * 100);
      insertSlot.run(slotId, id, line.sectionKey, line.brandId, priceKop, signedAt, signedAt);
      paymentSlots += 1;

      const totalKop = priceKop * line.qty;
      const advanceKop = Math.round(totalKop * 0.5);
      insertPayment.run(
        `pay-${pad(i, 3)}-${index + 1}-a`,
        slotId,
        isoDate(signedAt + 10 * DAY_MS),
        advanceKop,
        'advance',
        'Аванс 50%',
        1,
        signedAt,
        signedAt,
      );
      payments += 1;
      if (rnd() < 0.7) {
        insertPayment.run(
          `pay-${pad(i, 3)}-${index + 1}-f`,
          slotId,
          isoDate(signedAt + 200 * DAY_MS),
          totalKop - advanceKop,
          'final',
          '',
          0,
          signedAt,
          signedAt,
        );
        payments += 1;
      }
    });
  }

  // ── Двигатели ─────────────────────────────────────────────────────────────
  const brandNameById = new Map(brandIds.map((id, index) => [id, ENGINE_BRANDS[index] ?? id]));
  const SCRAP_REASONS = [
    'Трещина блока цилиндров',
    'Проворот вкладышей',
    'Излом коленчатого вала',
    'Несоответствие ремонтным размерам',
    'Коррозия гильз',
  ];
  const enginesTotal = count(150);
  for (let i = 1; i <= enginesTotal; i += 1) {
    const id = `engine-${pad(i, 3)}`;
    const contractId = pick(contractIds, rnd);
    const brandId = pick(brandIds, rnd);
    const arrivalAt = now - int(rnd, 20, 1400) * DAY_MS;
    w.entity(id, 'engine', arrivalAt);
    w.attr(id, 'engine', 'engine_number', `ДВ-${pad(1000 + i, 4)}`);
    w.attr(id, 'engine', 'engine_internal_number', `${int(rnd, 1, 400)}/${String(new Date(arrivalAt).getFullYear() % 100).padStart(2, '0')}`);
    w.attr(id, 'engine', 'contract_id', contractId);
    w.attr(id, 'engine', 'engine_brand_id', brandId);
    w.attr(id, 'engine', 'engine_brand', brandNameById.get(brandId) ?? brandId);
    w.attr(id, 'engine', 'arrival_date', arrivalAt);
    // Часть двигателей идёт по допсоглашению — отчёт различает основной раздел и ДС.
    if (rnd() < 0.2) w.attr(id, 'engine', 'contract_section_number', `ДС ${int(rnd, 1, 4)}`);
    // Прогресс считается по максимальному флагу статуса — раскладываем по стадиям.
    const stageRoll = rnd();
    if (stageRoll < 0.1) {
      // без статусов — 0% прогресса
    } else if (stageRoll < 0.28) {
      w.attr(id, 'engine', 'status_storage_received', true);
    } else if (stageRoll < 0.5) {
      w.attr(id, 'engine', 'status_repair_started', true);
    } else if (stageRoll < 0.72) {
      w.attr(id, 'engine', 'status_repaired', true);
    } else if (stageRoll < 0.94) {
      const shippedStatus = pick(['status_customer_sent', 'status_customer_accepted', 'status_rework_sent'], rnd);
      w.attr(id, 'engine', shippedStatus, true);
      const shippedAt = arrivalAt + int(rnd, 20, 400) * DAY_MS;
      if (shippedStatus === 'status_customer_sent') {
        w.attr(id, 'engine', 'status_customer_sent_date', shippedAt);
      } else if (shippedStatus === 'status_customer_accepted') {
        w.attr(id, 'engine', 'status_customer_accepted_date', shippedAt);
      } else {
        w.attr(id, 'engine', 'status_rework_sent_date', shippedAt);
      }
    } else {
      w.attr(id, 'engine', 'status_rejected', true);
    }
    if (rnd() < 0.04) {
      w.attr(id, 'engine', 'status_scrap_confirmed', true);
      w.attr(id, 'engine', 'status_scrap_confirmed_date', arrivalAt + int(rnd, 10, 200) * DAY_MS);
      w.attr(id, 'engine', 'scrap_reason', pick(SCRAP_REASONS, rnd));
    }
  }

  // ── Склад: локации, номенклатура, журнал движений ─────────────────────────
  // Журнал намеренно содержит и «доцепочечные» записи (без отпечатков), и один
  // разрыв hash-chain: отчёт «Проверка целостности журнала движений» должен
  // показывать на стенде оба случая, а не только зелёную цепочку.
  const workshopLocationIds: string[] = [];
  let warehouseLocationsTotal = 0;
  SYSTEM_WAREHOUSE_LOCATIONS.forEach(([id, code, name], index) => {
    insertLocation.run(
      id, 'system', code, name, null, 1, index + 1,
      now - 800 * DAY_MS, now - 800 * DAY_MS,
    );
    warehouseLocationsTotal += 1;
  });
  WORKSHOPS.forEach(([, name], index) => {
    const id = `loc-ws-${pad(index + 1, 2)}`;
    workshopLocationIds.push(id);
    insertLocation.run(
      id, 'workshop', `workshop_${index + 1}`, name, workshopIds[index] ?? null, 1,
      10 + index, now - 800 * DAY_MS, now - 800 * DAY_MS,
    );
    warehouseLocationsTotal += 1;
  });

  const nomenclatureIds: string[] = [];
  const nomenclatureTotal = count(40);
  // Часть номенклатуры — зеркала карточек деталей: без них аудиту двойного
  // учёта нечего сравнивать. Зеркала записаны в обеих формах спеки (плоской и
  // исторической вложенной под `raw`) — читатель обязан понимать обе.
  const mirrorTotal = Math.max(3, Math.min(partIds.length, Math.round(nomenclatureTotal * 0.3)));
  const mirrorNomenclature: Array<{ nomenclatureId: string; partId: string }> = [];
  for (let i = 1; i <= nomenclatureTotal; i += 1) {
    const id = `nom-${pad(i, 3)}`;
    nomenclatureIds.push(id);
    let specJson: string | null = null;
    if (i <= mirrorTotal) {
      const partId = partIds[(i - 1) % partIds.length] ?? '';
      const flat = { source: 'part', partId, article: partArticles.get(partId) ?? '' };
      specJson =
        i % 2 === 0
          ? JSON.stringify({ raw: JSON.stringify(flat), propertyValues: {} })
          : JSON.stringify(flat);
      mirrorNomenclature.push({ nomenclatureId: id, partId });
    }
    insertNomenclature.run(
      id,
      `НМ-${pad(i, 4)}`,
      `${pick(PRODUCT_NOUNS, rnd)} ${pick(PRODUCT_MODIFIERS, rnd)}`,
      specJson,
      now - 600 * DAY_MS,
      now - 600 * DAY_MS,
    );
  }

  const movementEngineIds = Array.from(
    { length: enginesTotal },
    (_, index) => `engine-${pad(index + 1, 3)}`,
  );
  const movementsTotal = count(140);
  // Исполнители: служебные клиенты, логины сотрудников и один логин, которого в
  // справочнике нет — журнал обязан показать его как есть, а не прочерком.
  const performerPool = [
    'local',
    'local',
    'web-admin',
    'kranovshik',
    ...employeeLogins.slice(0, 12),
  ];
  // Порядок цепочки обязан совпадать с порядком сортировки отчёта
  // (время движения → время создания → id), поэтому время строго растёт.
  const journalWindowMs = 600 * DAY_MS;
  const movementStepMs = Math.max(60_000, Math.floor(journalWindowMs / (movementsTotal * 3)));
  const preChainCount = Math.max(1, Math.min(movementsTotal - 2, int(rnd, 8, 14)));
  const brokenIndex = preChainCount + 1 + Math.floor((movementsTotal - preChainCount) / 2);
  const tamperedPrev = createHash('sha256').update('tampered').digest('hex');
  let chainPrev: string | null = null;
  let performedAt = now - journalWindowMs - 30 * DAY_MS;
  for (let i = 1; i <= movementsTotal; i += 1) {
    performedAt += int(rnd, 1, 3) * movementStepMs;
    const createdAt = performedAt + int(rnd, 0, 3600) * 1000;
    const recipe = pick(MOVEMENT_RECIPES, rnd);
    const id = `mov-${pad(i, 4)}`;
    const warehouseLocationId =
      recipe.location === 'workshop' ? pick(workshopLocationIds, rnd)
      : recipe.location === 'repair_fund' ? 'loc-repair-fund'
      : recipe.location === 'assembly' ? 'loc-assembly'
      : recipe.location === 'scrap' ? 'loc-scrap'
      : 'loc-default';
    const engineId = recipe.withEngine ? pick(movementEngineIds, rnd) : null;
    const reason = recipe.withReason ? pick(DEFECT_REASONS, rnd) : null;
    const qty = int(rnd, 1, 6);

    let prevHash: string | null = null;
    let selfHash: string | null = null;
    if (i > preChainCount) {
      prevHash = i === brokenIndex ? tamperedPrev : chainPrev;
      selfHash = createHash('sha256')
        .update(`${prevHash ?? ''}|${id}|${performedAt}|${recipe.movementType}|${qty}|${recipe.direction}`)
        .digest('hex');
      chainPrev = selfHash;
    }

    insertMovement.run(
      id,
      pick(nomenclatureIds, rnd),
      warehouseLocationId,
      recipe.movementType,
      qty,
      recipe.direction,
      engineId,
      reason,
      performedAt,
      pick(performerPool, rnd),
      prevHash,
      selfHash,
      createdAt,
    );
  }

  // ── Остатки по складам: зеркала карточек деталей и двойной учёт ───────────
  // Аудит должен видеть на стенде все три случая: раздвоенный остаток, остаток
  // только по номенклатуре-зеркалу и остаток только по карточке детали
  // (legacy-контур). Отдельная строка с резервом больше остатка показывает, как
  // доступный остаток гасится в ноль.
  const balanceLocationIds = [
    'loc-default',
    'loc-repair-fund',
    'loc-assembly',
    'loc-scrap',
    ...workshopLocationIds,
  ];
  let stockBalances = 0;
  const insertBalanceRow = (
    nomenclatureId: string | null,
    partCardId: string | null,
    locationId: string | null,
    qty: number,
    reservedQty: number,
  ): void => {
    stockBalances += 1;
    insertBalance.run(
      `bal-${pad(stockBalances, 4)}`,
      nomenclatureId,
      partCardId,
      locationId,
      qty,
      reservedQty,
      now - int(rnd, 1, 90) * DAY_MS,
    );
  };
  mirrorNomenclature.forEach((mirror, index) => {
    const locationId = pick(balanceLocationIds, rnd);
    const qty = int(rnd, 2, 40);
    const reservedQty = int(rnd, 0, Math.min(4, qty - 1));
    const mode = index % 3;
    // 0 — двойной учёт (обе стороны на одном складе), 1 — только номенклатура,
    // 2 — только карточка детали.
    if (mode !== 2) {
      insertBalanceRow(mirror.nomenclatureId, null, locationId, qty, reservedQty);
    }
    if (mode !== 1) {
      // Остаток по карточке намеренно отличается от номенклатурного — расхождение
      // видно в колонках, а не только по факту двух строк.
      const cardQty = Math.max(1, qty + int(rnd, -3, 6));
      const cardReserved = int(rnd, 0, Math.min(3, cardQty - 1));
      insertBalanceRow(null, mirror.partId, locationId, cardQty, cardReserved);
    }
  });
  const mirrorPartIds = new Set(mirrorNomenclature.map((mirror) => mirror.partId));
  const legacyPartIds = partIds.filter((partId) => !mirrorPartIds.has(partId));
  const legacyBalancesTotal = Math.max(2, Math.min(legacyPartIds.length, count(6)));
  for (let i = 0; i < legacyBalancesTotal; i += 1) {
    const partId = legacyPartIds[i] ?? '';
    const qty = int(rnd, 1, 25);
    // Первая строка — без склада: v3 относит такие строки к основному складу.
    const locationId = i === 0 ? null : pick(balanceLocationIds, rnd);
    // Вторая — с резервом больше остатка: доступный остаток нулевой, и строка в
    // аудит не попадает. Остальные — с резервом в пределах остатка.
    const reservedQty = i === 1 ? qty + int(rnd, 1, 5) : int(rnd, 0, Math.max(0, qty - 1));
    insertBalanceRow(null, partId, locationId, qty, reservedQty);
  }

  // ── Дети сотрудников и подарки (строгие таблицы) ──────────────────────────
  const childrenTotal = count(40);
  const yearStart = new Date(new Date(now).getFullYear(), 0, 1).getTime();
  const giftsWindow = Math.max(DAY_MS, now - yearStart);
  let gifts = 0;
  for (let i = 1; i <= childrenTotal; i += 1) {
    const id = `child-${pad(i, 3)}`;
    const male = rnd() < 0.5;
    const parentId = pick(employeeIds, rnd);
    const parentSurname = employeeSurnames.get(parentId) ?? pick(LAST_NAMES, rnd);
    const surnameBase = baseSurname(parentSurname);
    const last = male ? surnameBase : femaleSurname(surnameBase);
    const first = male ? pick(CHILD_FIRST_MALE, rnd) : pick(CHILD_FIRST_FEMALE, rnd);
    const birthDate = now - int(rnd, 365, 16 * 365) * DAY_MS;
    const tags: string[] = [];
    if (rnd() < 0.15) tags.push('svo');
    if (rnd() < 0.08) tags.push('treatment');
    insertChild.run(id, parentId, `${last} ${first}`, birthDate, male ? 'male' : 'female', JSON.stringify(tags));
    if (rnd() < 0.5) {
      const giftsCount = int(rnd, 1, 2);
      for (let g = 0; g < giftsCount; g += 1) {
        gifts += 1;
        insertGift.run(`gift-${pad(gifts, 3)}`, id, yearStart + Math.floor(rnd() * giftsWindow));
      }
    }
  }

  return {
    entityTypes: w.typeCount,
    entities: w.entities,
    attributeValues: w.values,
    workshops: workshopIds.length,
    children: childrenTotal,
    gifts,
    paymentSlots,
    payments,
    nomenclature: nomenclatureTotal,
    warehouseLocations: warehouseLocationsTotal,
    stockMovements: movementsTotal,
    stockBalances,
  };
}

/** Коды статусов двигателя — для документации и тестов. */
export const DEMO_ENGINE_STATUS_CODES = ENGINE_STATUS_CODES;
