// Starts the local engine: serves the built site (dist/) and reads Free-Work on request.
// Run with `npm run engine` from the project root (after `npm run build`).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './server';
import { ENGINE_SOURCES, runSource } from './sources';

const engineDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.resolve(engineDir, '..', 'dist');

async function main(): Promise<void> {
  if (!fs.existsSync(path.join(distDir, 'index.html'))) {
    console.error(`Le site n'est pas construit : ${path.join(distDir, 'index.html')} est introuvable.\nLancez d'abord « npm run build » à la racine du projet, puis « npm run engine ».`);
    process.exit(1);
  }
  const server = await startServer({
    distDir,
    sources: ENGINE_SOURCES.map((s) => ({ ...s })),
    runSource,
  });
  // The only line the engine prints at startup; the token is shown once, here.
  console.log(`Moteur prêt : ${server.url}/  (jeton de cette session : ${server.token}). Ouvrez le site par cette adresse. Ctrl+C pour arrêter.`);

  let stopping = false;
  const stop = (): void => {
    if (stopping) return;
    stopping = true;
    void server.close().finally(() => process.exit(0));
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
