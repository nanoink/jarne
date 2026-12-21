import { defineConfig } from '@playwright/test';
import { readFile } from 'node:fs/promises';
const { origin, legacyOrigin } = JSON.parse(await readFile('ops/vercel.project.json', 'utf8'));
process.env.NEON_TEST_TARGET = 'production';
process.env.NEON_TEST_ORIGIN = origin;
if (legacyOrigin) process.env.NEON_TEST_LEGACY_ORIGIN = legacyOrigin;
export default defineConfig({
  testDir: './tests/neon',
  fullyParallel: false,
  workers: 1,
  timeout: 240000,
  expect: { timeout: 20000 },
  reporter: 'list',
  use: {
    baseURL: origin,
    viewport: { width: 1440, height: 1100 },
    trace: 'off',
  },
});
