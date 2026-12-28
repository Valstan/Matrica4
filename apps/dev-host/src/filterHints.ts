/**
 * Подсказки по фильтрам отчётов — для страницы оболочки.
 *
 * Формат `filters` у каждого отчёта свой (контракт передаёт их как
 * `Readonly<Record<string, unknown>>`); здесь собрано известное на Ф1, чтобы
 * фильтры можно было пробовать руками без чтения кода модуля.
 */
export interface FilterHint {
  /** Ключи фильтра и их допустимые значения (через `|`), либо описание. */
  keys: ReadonlyArray<{ key: string; values: string }>;
}

export const FILTER_HINTS: Readonly<Record<string, FilterHint>> = {
  'reports.employees_roster': {
    keys: [{ key: 'employmentStatus', values: 'работает | уволен | all' }],
  },
  'reports.products_catalog': { keys: [] },
  'reports.organization_structure': {
    keys: [
      { key: 'structureKind', values: 'all | workshop | department' },
      { key: 'includeInactive', values: 'true | false' },
      { key: 'includeEmpty', values: 'true | false' },
    ],
  },
  'reports.tools_inventory': {
    keys: [
      { key: 'startMs', values: 'начало периода, мс (необязательно)' },
      { key: 'endMs', values: 'конец периода, мс' },
      { key: 'departmentIds', values: 'массив id подразделений' },
      { key: 'status', values: 'all | in_inventory | retired' },
    ],
  },
  'reports.services_pricelist': {
    keys: [{ key: 'onlyLinkedParts', values: 'true | false' }],
  },
  'reports.children_roster': {
    keys: [
      { key: 'startMs', values: 'начало периода по дате рождения, мс' },
      { key: 'endMs', values: 'конец периода, мс' },
      { key: 'state', values: 'all | active | silver' },
    ],
  },
  'reports.parts_compatibility': {
    keys: [
      { key: 'brandIds', values: 'массив id марок двигателей' },
      { key: 'supplierIds', values: 'массив id поставщиков' },
    ],
  },
  'reports.counterparties_summary': {
    keys: [
      { key: 'startMs', values: 'начало периода по дате подписания, мс' },
      { key: 'endMs', values: 'конец периода, мс' },
      { key: 'counterpartyIds', values: 'массив id контрагентов' },
    ],
  },
  'reports.contracts_finance': {
    keys: [
      { key: 'startMs', values: 'начало периода, мс' },
      { key: 'endMs', values: 'конец периода, мс' },
      { key: 'counterpartyIds', values: 'массив id контрагентов' },
      { key: 'contractIds', values: 'массив id договоров' },
      { key: 'status', values: 'all | active | overdue | completed' },
      { key: 'dueState', values: 'all | overdue | due_30 | due_90 | no_due' },
      { key: 'igkState', values: 'all | with | without' },
      { key: 'separateAccountState', values: 'all | with | without' },
    ],
  },
  'reports.contracts_deadlines': {
    keys: [
      { key: 'startMs', values: 'начало периода, мс' },
      { key: 'endMs', values: 'конец периода, мс' },
      { key: 'counterpartyIds', values: 'массив id контрагентов' },
      { key: 'contractIds', values: 'массив id договоров' },
      { key: 'dueState', values: 'all | overdue | due_30 | due_90 | no_due' },
      { key: 'progressState', values: 'all | no_progress | in_progress | completed' },
    ],
  },
  'reports.contracts_requisites': {
    keys: [
      { key: 'startMs', values: 'начало периода, мс' },
      { key: 'endMs', values: 'конец периода, мс' },
      { key: 'counterpartyIds', values: 'массив id контрагентов' },
      { key: 'contractIds', values: 'массив id договоров' },
      { key: 'igkState', values: 'all | with | without' },
      { key: 'separateAccountState', values: 'all | with | without' },
    ],
  },
  'reports.contracts_payments': {
    keys: [
      { key: 'contractIds', values: 'массив id договоров' },
      { key: 'kinds', values: 'contract_price | advance | extra_advance | final' },
      { key: 'startMs', values: 'начало периода по дате платежа, мс' },
      { key: 'endMs', values: 'конец периода, мс' },
    ],
  },
  'reports.engine_flow_by_counterparty': {
    keys: [
      { key: 'arrivalStartMs', values: 'дата прихода, с, мс (необязательно)' },
      { key: 'arrivalEndMs', values: 'дата прихода, по, мс' },
      { key: 'shippingStartMs', values: 'дата отгрузки, с, мс' },
      { key: 'shippingEndMs', values: 'дата отгрузки, по, мс' },
      { key: 'counterpartyIds', values: 'массив id заказчиков' },
      { key: 'contractIds', values: 'массив id договоров' },
      { key: 'brandIds', values: 'массив id марок (engine_brand_id)' },
      { key: 'scrapFilter', values: 'all | yes | no' },
      { key: 'onSiteFilter', values: 'all | yes | no' },
      { key: 'repairActiveFilter', values: 'all | yes | no' },
      { key: 'contractSectionFilter', values: 'all | primary | addon' },
      { key: 'engineNumberQuery', values: 'номер двигателя содержит' },
      { key: 'yearOrder', values: 'desc | asc' },
      { key: 'showBrandSummary', values: 'true | false' },
      { key: 'showContractSubtotals', values: 'true | false' },
    ],
  },
  'reports.workshop_throughput': {
    keys: [
      { key: 'startMs', values: 'начало периода, мс (необязательно)' },
      { key: 'endMs', values: 'конец периода, мс' },
      { key: 'warehouseIds', values: 'массив id складских локаций цехов' },
    ],
  },
  'reports.defect_returns_summary': {
    keys: [
      { key: 'startMs', values: 'начало периода, мс (необязательно)' },
      { key: 'endMs', values: 'конец периода, мс' },
      { key: 'mode', values: 'all | rework | scrap' },
    ],
  },
  'reports.movement_integrity_audit': {
    keys: [
      { key: 'startMs', values: 'начало периода, мс (необязательно)' },
      { key: 'endMs', values: 'конец периода, мс' },
      { key: 'includePreChain', values: 'true | false' },
    ],
  },
  'reports.part_movement_journal': {
    keys: [
      { key: 'startMs', values: 'начало периода, мс (необязательно)' },
      { key: 'endMs', values: 'конец периода, мс' },
      { key: 'warehouseIds', values: 'массив id складских локаций (пусто — все)' },
      {
        key: 'movementTypes',
        values:
          'dismantle_in | dismantle_scrap_in | repair_out | repair_in | assembly_consumption_out | assembly_consumption_in | assembly_return_out | assembly_return_in_rework | assembly_return_in_scrap | receipt | issue | writeoff | transfer_in | transfer_out',
      },
      { key: 'engineId', values: 'номер двигателя из карточки или его id' },
      { key: 'nomenclatureSearch', values: 'часть названия или кода детали' },
    ],
  },
  'reports.warehouse_stock_path_audit': {
    keys: [{ key: 'warehouseIds', values: 'массив id складских локаций (пусто — все)' }],
  },
};
