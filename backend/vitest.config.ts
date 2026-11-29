import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    setupFiles: [],
    globalSetup: [],
    include: ['src/tests/**/*.test.ts'],
  },
  server: {
    deps: {
      external: ['mongodb-memory-server'],
    },
  },
});
