import { defineConfig } from 'vitest/config';

/**
 * Integration tests that run against a REAL PostgreSQL database.
 *
 * Separate from the unit suite on purpose:
 *  - unit suite (`vitest.config.ts`) globally mocks `pg` — it can never catch
 *    SQL bugs such as a missing tenant filter or an RLS bypass;
 *  - this config has NO mocks, so queries actually execute.
 *
 * Run: npx vitest run --config vitest.integration.config.ts
 * Requires DATABASE_URL (defaults to the dev compose Postgres on localhost).
 */
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/test-integration/**/*.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    fileParallelism: false,
  },
});
