// Keeps `src/game-data.ts` current while the dev server runs, as the SDK build's `generate-property-metadata` step does.
import { spawn } from 'child_process';
import type { ChildProcess } from 'child_process';
import fs from 'fs';
import path from 'path';

import { PROJECT_ROOT, projectRelative } from './project.js';

import type { DevServer } from './project.js';

/** Files the metadata generator writes; changing them must not start it again. */
const GENERATED_SOURCE_FILES = new Set(['src/game-data.ts', 'src/auto-imports.ts']);

/** The file the metadata generator writes, which the game entry imports. */
const GAME_DATA_FILE = path.join(PROJECT_ROOT, 'src', 'game-data.ts');

/** True for a game or pack source file whose edit can change the property metadata in `src/game-data.ts`. */
function isMetadataInput(file: string): boolean {
  const relative = projectRelative(file);
  if (!relative.endsWith('.ts') || GENERATED_SOURCE_FILES.has(relative)) return false;
  return relative.startsWith('src/') || /^packs\/[^/]+\/src\//.test(relative);
}

function readIfExists(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/**
 * Keeps `src/game-data.ts` current while the dev server runs: once on start, then after a game source file changes, it
 * runs the engine's metadata generator (the `generate-property-metadata` script) in the background. The generator
 * rewrites the file only when the metadata changed, and Vite then reloads the page a second time. When the file does
 * not exist yet, the server waits for the first run, so the page never imports a missing file. Type errors are not
 * checked here: run `tsc --noEmit --watch` or rely on the IDE.
 */
export function genesysDevPropertyMetadata() {
  const generator = path.join(PROJECT_ROOT, 'node_modules', '@gnsx', 'genesys.js', 'scripts', 'generate-property-metadata.ts');
  let timer: ReturnType<typeof setTimeout> | undefined;
  let child: ChildProcess | undefined;
  let closed = false;
  return {
    name: 'genesys-dev-property-metadata',
    apply: 'serve' as const,
    async configureServer(server: DevServer) {
      if (!fs.existsSync(generator)) {
        server.config.logger.warn('[genesys] The engine has no metadata generator: src/game-data.ts is not kept current.');
        return;
      }
      const logger = server.config.logger;
      let again = false;
      const run = (): Promise<void> => new Promise((resolve) => {
        if (child || closed) {
          again = !closed;
          resolve();
          return;
        }
        const started = Date.now();
        const before = readIfExists(GAME_DATA_FILE);
        let output = '';
        // A tsconfig picked for whatever started Vite is not the project's: the generator finds the project's own.
        const env = { ...process.env };
        delete env.TSX_TSCONFIG_PATH;
        child = spawn(process.execPath, ['--import', 'tsx', generator, 'src/game-data.ts'], { cwd: PROJECT_ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
        child.stdout?.on('data', (chunk: Buffer) => { output += chunk.toString(); });
        child.stderr?.on('data', (chunk: Buffer) => { output += chunk.toString(); });
        child.on('close', (code: number | null) => {
          child = undefined;
          if (closed) {
            resolve();
            return;
          }
          if (code !== 0) {
            logger.warn(`[genesys] Property metadata generation failed (exit ${code}):\n${output.trim()}`);
          } else {
            const changed = readIfExists(GAME_DATA_FILE) !== before;
            logger.info(`[genesys] Property metadata ${changed ? 'updated' : 'unchanged'} (${Date.now() - started} ms)`);
          }
          resolve();
          if (again) {
            again = false;
            void run();
          }
        });
      });
      server.watcher.on('all', (_event, file) => {
        if (closed || !isMetadataInput(file)) return;
        clearTimeout(timer);
        timer = setTimeout(() => void run(), 300);
      });
      const firstRun = run();
      if (!fs.existsSync(GAME_DATA_FILE)) {
        logger.info('[genesys] Writing src/game-data.ts before the server starts...');
        await firstRun;
      }
    },
    /** Stops a waiting run, and a running generator; the server closes once it has exited, so nothing holds the folder. */
    async buildEnd() {
      closed = true;
      clearTimeout(timer);
      const running = child;
      if (!running) return;
      const exited = new Promise<void>((resolve) => running.once('close', () => resolve()));
      running.kill();
      await Promise.race([exited, new Promise<void>((resolve) => setTimeout(resolve, 5000))]);
    },
  };
}
