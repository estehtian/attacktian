// The game's sources as one module, the entry the SDK build bundles.
import fs from 'fs';
import path from 'path';

import { PROJECT_ROOT, projectRelative, projectUrl } from './project.js';

import type { DevServer } from './project.js';

/** The URL `scripts/genesys/dev/hot-reload.ts` imports the game from. Keep the two in step. */
const DEV_GAME_ENTRY_URL = '/@genesys/dev-game-entry.ts';
const DEV_GAME_ENTRY_ID = '\0genesys-dev-game-entry';

/** The game's entry file, as the SDK build names it. */
const GAME_FILE_NAME = 'game.ts';

/** The files the game entry imports first, in the game file's folder: a legacy `auto-imports.ts` wins over `game-data.ts`. */
const GAME_ROOT_IMPORT_NAMES = ['auto-imports.ts', 'game-data.ts'];

/** Folders the build skips when it looks for the game file. Keep in step with `PROJECT_SCENE_SCAN_EXCLUDED_FOLDERS`. */
const GAME_FILE_SCAN_SKIPPED_FOLDERS = new Set(['node_modules', '.git', '.engine', '.editor', '.dist']);

function listGameFiles(folder: string): string[] {
  const found: string[] = [];
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      if (!GAME_FILE_SCAN_SKIPPED_FOLDERS.has(entry.name)) found.push(...listGameFiles(file));
    } else if (entry.name === GAME_FILE_NAME) {
      found.push(file);
    }
  }
  return found;
}

/**
 * The game's entry file as the SDK build picks it: `src/game.ts`, else the one `game.ts` below `src/`. Otherwise the
 * message the build fails with.
 */
function findGameFile(): { file: string } | { error: string } {
  const srcDir = path.join(PROJECT_ROOT, 'src');
  const top = path.join(srcDir, GAME_FILE_NAME);
  if (fs.existsSync(top)) return { file: top };
  const found = fs.existsSync(srcDir) ? listGameFiles(srcDir) : [];
  if (found.length === 1) return { file: found[0] };
  return found.length === 0
    ? { error: `Game file ${GAME_FILE_NAME} does not exist` }
    : { error: `Multiple game files found: ${found.join(', ')}` };
}

/** True when adding or removing `file` can change what the game entry imports. */
function isGameEntryInput(file: string): boolean {
  const relative = projectRelative(file);
  const name = path.basename(file);
  return relative.startsWith('src/') && (name === GAME_FILE_NAME || GAME_ROOT_IMPORT_NAMES.includes(name));
}

/**
 * Serves the game's sources as one module at {@link DEV_GAME_ENTRY_URL}, the entry the build bundles: it imports
 * `game-data.ts` first (or a legacy `auto-imports.ts`) from the game file's folder, which imports every registered
 * class, then re-exports the game. The dev page then runs the game from `src/` with no build, and Vite reloads the page
 * on every edit. Adding or deleting a game file or one of those imports builds the entry again.
 */
export function genesysDevGameEntry() {
  return {
    name: 'genesys-dev-game-entry',
    apply: 'serve' as const,
    enforce: 'pre' as const,
    resolveId(id: string) {
      return id === DEV_GAME_ENTRY_URL ? DEV_GAME_ENTRY_ID : null;
    },
    load(id: string) {
      if (id !== DEV_GAME_ENTRY_ID) return null;
      const game = findGameFile();
      if ('error' in game) {
        return `throw new Error(${JSON.stringify(`[genesys] ${game.error}: the dev page cannot start the game.`)});\n`;
      }
      const gameDir = path.dirname(game.file);
      const rootName = GAME_ROOT_IMPORT_NAMES.find((name) => fs.existsSync(path.join(gameDir, name))) ?? 'game-data.ts';
      const root = path.join(gameDir, rootName);
      return `import ${JSON.stringify(projectUrl(root))};\nexport * from ${JSON.stringify(projectUrl(game.file))};\n`;
    },
    configureServer(server: DevServer) {
      server.watcher.on('all', (event, file) => {
        if ((event !== 'add' && event !== 'unlink') || !isGameEntryInput(file)) return;
        const entry = server.moduleGraph.getModuleById(DEV_GAME_ENTRY_ID);
        if (!entry) return;
        server.moduleGraph.invalidateModule(entry as never);
        server.ws.send({ type: 'full-reload' });
      });
    },
  };
}
