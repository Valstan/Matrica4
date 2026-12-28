import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { Kernel } from '@matrica4/kernel';
import { openSqliteDataSource } from './dataSource.js';
import { seedDemoData } from './seed.js';
import { createDevServer } from './server.js';

/**
 * CLI локального стенда:
 *   node dist/main.js seed    — пересоздать демо-базу (выдуманные данные);
 *   node dist/main.js start   — поднять ядро и оболочку (по умолчанию).
 *
 * Настройки — только переменными окружения, чтобы в репозитории не было ни
 * хостов, ни портов, ни путей (D-038):
 *   MATRICA4_DEMO_DB     — файл базы стенда (по умолчанию `.local/demo.sqlite`);
 *   MATRICA4_DEMO_SCALE  — множитель объёма сида;
 *   MATRICA4_DEV_HOST    — адрес привязки (по умолчанию `localhost`);
 *   MATRICA4_DEV_PORT    — порт (по умолчанию 0 — свободный).
 */

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const localDir = join(repoRoot, '.local');
const dbPath = process.env.MATRICA4_DEMO_DB
  ? resolve(process.env.MATRICA4_DEMO_DB)
  : join(localDir, 'demo.sqlite');
const modulesDir = join(repoRoot, 'modules');
const stateDir = join(localDir, 'state');
const host = process.env.MATRICA4_DEV_HOST ?? 'localhost';
const port = Number.parseInt(process.env.MATRICA4_DEV_PORT ?? '0', 10) || 0;
const scale = Number.parseFloat(process.env.MATRICA4_DEMO_SCALE ?? '1') || 1;

function seed(): void {
  mkdirSync(dirname(dbPath), { recursive: true });
  const database = new DatabaseSync(dbPath);
  try {
    const stats = seedDemoData(database, { scale });
    console.log(`Сид готов: ${dbPath}`);
    console.log(
      `  типов: ${stats.entityTypes}, сущностей: ${stats.entities}, значений: ${stats.attributeValues}, ` +
        `цехов: ${stats.workshops}, детей: ${stats.children}, подарков: ${stats.gifts}, ` +
        `слотов платежей: ${stats.paymentSlots}, платежей: ${stats.payments}, ` +
        `номенклатуры: ${stats.nomenclature}, локаций: ${stats.warehouseLocations}, ` +
        `движений: ${stats.stockMovements}, остатков: ${stats.stockBalances}`,
    );
  } finally {
    database.close();
  }
}

async function start(): Promise<void> {
  if (!existsSync(dbPath)) {
    console.log('База стенда не найдена — создаю демо-сид.');
    seed();
  }

  const source = openSqliteDataSource(dbPath);
  const kernel = new Kernel({ modulesDir, stateDir });
  const modules = await kernel.start();
  for (const module of modules) {
    console.log(`[${module.state}] ${module.name}${module.reason ? ` — ${module.reason}` : ''}`);
  }
  const reports = kernel.reports.list();
  const pages = kernel.pages.list();
  console.log(`Отчётов в реестре: ${reports.length}, страниц: ${pages.length}`);
  if (reports.length === 0) {
    console.log('Внимание: отчётов нет — проверьте, что модули собраны (pnpm build).');
  }

  const server = createDevServer({ kernel, data: source.port });
  await new Promise<void>((resolveListen, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolveListen());
  });
  const address = server.address();
  const actualPort = typeof address === 'object' && address !== null ? address.port : port;
  console.log(`Оболочка: http://${host}:${actualPort}/`);
  console.log('Остановка: Ctrl+C');

  let stopping = false;
  const shutdown = (): void => {
    if (stopping) return;
    stopping = true;
    server.close();
    void kernel.stop().finally(() => {
      source.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

const command = process.argv[2] ?? 'start';
const run = command === 'seed' ? Promise.resolve(seed()) : start();
run.catch((err: unknown) => {
  console.error(`Стенд не запустился: ${String(err)}`);
  process.exit(1);
});
