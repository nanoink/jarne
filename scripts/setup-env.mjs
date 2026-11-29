import { copyFile, mkdir } from 'node:fs/promises';
import { constants } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { configFiles } from './env-config.mjs';

export async function prepareEnvironment(root, log = console.log) {
  for (const config of configFiles) {
    const destination = resolve(root, config.destination);
    await mkdir(dirname(destination), { recursive: true });
    try {
      await copyFile(resolve(root, config.example), destination, constants.COPYFILE_EXCL);
      log(`Criado: ${config.destination} (valores sensiveis vazios).`);
    } catch (error) {
      if (error.code === 'EEXIST')
        log(`Preservado: ${config.destination} (nenhum valor alterado).`);
      else throw error;
    }
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await prepareEnvironment(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
}
