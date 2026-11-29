import { defineConfig } from '@playwright/test';
import { readEnvFile } from './scripts/env-file.mjs';
const runtime = await readEnvFile(
  process.env.NEON_TEST_TARGET === 'production'
    ? 'api/.dev.vars'
    : 'ops/.env.runtime-validation.local',
);
export default defineConfig({
  testDir: './tests/neon',
  fullyParallel: false,
  workers: 1,
  timeout: 240000,
  expect: { timeout: 20000 },
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:5174', viewport: { width: 1440, height: 1100 }, trace: 'off' },
  webServer: {
    command: 'npm run dev -- --port 5174',
    url: 'http://127.0.0.1:5174',
    reuseExistingServer: false,
    env: {
      ...runtime,
      VITE_DATA_MODE: 'neon',
      API_PORT: '3002',
      APP_ORIGIN: 'http://127.0.0.1:5174',
      ALLOWED_ORIGINS: 'http://127.0.0.1:5174',
    },
  },
});
