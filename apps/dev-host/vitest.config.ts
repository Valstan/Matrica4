import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: {
    alias: {
      // Тесты гоняются без предварительной сборки контракта и оболочки.
      '@matrica4/contract': fileURLToPath(new URL('../../core/contract/src/index.ts', import.meta.url)),
      '@matrica4/ui-shell': fileURLToPath(new URL('../../core/ui-shell/src/index.ts', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
  },
});
