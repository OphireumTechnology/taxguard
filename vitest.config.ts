import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/tests/**/*.test.{ts,tsx}'],
    exclude: ['qa/**', 'node_modules/**', 'dist/**', 'build/**'],
    testTimeout: 20000,
    hookTimeout: 20000,
  },
});
