import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

// Existing process variables (Vercel) always win. Never send this module to Vite.
export function loadServerEnv() {
  // Hosted Functions receive only the explicitly configured runtime variables.
  if (process.env.VERCEL) return;
  for (const file of ['api/.dev.vars', '.env.local']) {
    try {
      for (const [key, value] of Object.entries(parseEnv(readFileSync(file, 'utf8')))) {
        if (value && !process.env[key]) process.env[key] = value;
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
}
