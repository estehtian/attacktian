// The project as the hot reload plugins see it: its folder, paths relative to it, and the dev server they hook into.
import type { IncomingMessage, ServerResponse } from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

/** The project folder: this file sits in `<project>/.genesys/sdk/hot-reload/`. */
export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

/** The fields of Vite's dev server the plugins use. (Its `ViteDevServer` type from `vite` does not resolve in every project.) */
export type DevServer = {
  watcher: { on(event: 'all', listener: (event: string, file: string) => void): unknown };
  config: { logger: { info(message: string): void; warn(message: string): void }; server: { watch?: unknown } };
  middlewares: { use(route: string, handler: (req: IncomingMessage, res: ServerResponse) => void): unknown };
  moduleGraph: { getModuleById(id: string): unknown; invalidateModule(module: never): void };
  ws: { send(payload: { type: 'full-reload' }): void };
};

/** A root-relative URL Vite serves `file` at. */
export function projectUrl(file: string): string {
  return `/${path.relative(PROJECT_ROOT, file).split(path.sep).join('/')}`;
}

/** The project folder by its real path, for a file Vite reports through a link to the project. Read on first use. */
let realProjectRoot: string | undefined;

/**
 * `file` relative to the project, with `/`. Vite reports files under its root, which can be a link to the project
 * folder while this file sits at the real path (or the reverse), so both are tried.
 */
export function projectRelative(file: string): string {
  const direct = path.relative(PROJECT_ROOT, file);
  if (!direct.startsWith('..') && !path.isAbsolute(direct)) return direct.split(path.sep).join('/');
  let realFile = file;
  try {
    // The folder, which still exists when the file was just deleted.
    realFile = path.join(fs.realpathSync(path.dirname(file)), path.basename(file));
  } catch {
    // Not under the project.
  }
  realProjectRoot ??= fs.realpathSync(PROJECT_ROOT);
  return path.relative(realProjectRoot, realFile).split(path.sep).join('/');
}
