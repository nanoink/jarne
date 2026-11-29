import { readFile, writeFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
export async function readEnvFile(path) {
  try {
    return parseEnv(await readFile(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
}
export async function patchEnvFile(path, entries) {
  let source = '';
  try {
    source = await readFile(path, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  for (const [key, value] of Object.entries(entries)) {
    if (!/^[A-Z_][A-Z_0-9]*$/.test(key) || /[\r\n]/.test(value))
      throw new Error('Invalid env entry');
    const line = `${key}=${JSON.stringify(value)}`;
    const pattern = new RegExp(`^${key}=.*$`, 'm');
    source = pattern.test(source)
      ? source.replace(pattern, () => line)
      : `${source.trimEnd()}\n${line}\n`;
  }
  await writeFile(path, source, { mode: 0o600 });
}
