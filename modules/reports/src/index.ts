import type { ModuleActivate, ModuleHealth } from '@matrica4/contract';

/**
 * Модуль отчётов (Ф1). Сами отчёты — декларативные вклады `contributes.reports`:
 * ядро грузит их entry в реестр `ctx.proposed_reports`; здесь только точка
 * активации модуля (жизненный цикл и health).
 */
const activate: ModuleActivate = (ctx) => {
  const ownReports = (ctx.proposed_reports?.list() ?? []).filter(
    (report) => report.module === ctx.manifest.name,
  );
  ctx.log.info(`модуль отчётов активирован: вкладов ${ownReports.length}`);

  return {
    health: (): ModuleHealth => ({ status: 'ok' }),
    deactivate: () => {
      ctx.log.info('модуль отчётов деактивирован');
    },
  };
};

export default activate;
