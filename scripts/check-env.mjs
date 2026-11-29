import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectConfiguration, parseConfig } from './env-config.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const values = {};
let missingFile = false;
for (const [name, path] of [
  ['frontend', '.env.local'],
  ['api', 'api/.dev.vars'],
  ['ops', 'ops/.env.local'],
]) {
  try {
    values[name] = parseConfig(await readFile(resolve(root, path), 'utf8'));
  } catch {
    console.error(
      `Nao foi possivel ler ${path}. Execute npm run env:setup ou confira o formato, sem compartilhar seu conteudo.`,
    );
    missingFile = true;
  }
}
if (!missingFile) {
  const report = inspectConfiguration(values, { ready: process.argv.includes('--ready') });
  for (const entry of report.errors)
    console.error(`ERRO: ${entry.file} | ${entry.variable} | ${entry.problem}`);
  for (const entry of report.pending) console.log(`PENDENTE: ${entry.file} | ${entry.variable}`);
  console.log(
    report.valid
      ? 'Estrutura dos arquivos validada. Nenhum secret foi exibido.'
      : 'Corrija os erros antes de continuar. Nenhum secret foi exibido.',
  );
  console.log(
    'Este comando nao acessa contas remotas e nao comprova autenticacao, entrega de e-mail ou permissao dos tokens.',
  );
  if (report.errors.length || (report.readyRequested && report.pending.length))
    process.exitCode = 1;
} else process.exitCode = 1;
