import { defineConfig } from '@playwright/test';
process.env.NEON_TEST_TARGET = 'production';
process.env.NEON_TEST_ORIGIN = 'https://jarne.vercel.app';
export default defineConfig({
  testDir: './tests/neon',
  fullyParallel: false,
  workers: 1,
  timeout: 240000,
  expect: { timeout: 20000 },
  reporter: 'list',
  use: {
    baseURL: 'https://jarne.vercel.app',
    viewport: { width: 1440, height: 1100 },
    trace: 'off',
  },
});
