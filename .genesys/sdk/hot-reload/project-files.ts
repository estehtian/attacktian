// Hot reload's link to the dev page: the switch it reads, the project's file list, and page reloads for content edits.
import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';

import { PROJECT_ROOT, projectRelative } from './project.js';

import type { DevServer } from './project.js';

/** The URL `scripts/genesys/dev/hot-reload.ts` lists the project's files from. Keep the two in step. */
const DEV_PROJECT_FILES_URL = '/@genesys/project-files.json';

/** Root folders that hold no game files: build output. Hidden root folders (tools, git, `.dist`) are skipped too. */
const PROJECT_FILES_SKIPPED_ROOT_FOLDERS = new Set(['dist']);

type ProjectFileItem = { name: string; path: string; size: number; modifiedTime: Date; isDirectory: boolean };

/**
 * The project's own files and folders, paths relative to the project with `/`. Skips `node_modules` at any depth, and
 * hidden folders (`.git`, `.dist`, `.genesys`, editor and agent folders) and `dist` at the root. Follows links to
 * folders, except a link back into a folder it is inside, and leaves out a link that leads nowhere.
 */
async function listProjectFiles(): Promise<ProjectFileItem[]> {
  const items: ProjectFileItem[] = [];
  const scan = async (folder: string, ancestors: ReadonlySet<string>): Promise<void> => {
    const real = await fs.promises.realpath(path.join(PROJECT_ROOT, folder));
    if (ancestors.has(real)) return;
    const inside = new Set(ancestors).add(real);
    const entries = await fs.promises.readdir(real, { withFileTypes: true });
    const found = await Promise.all(entries.map(async (entry) => {
      try {
        return { entry, stats: await fs.promises.stat(path.join(real, entry.name)) };
      } catch {
        return null;
      }
    }));
    const subfolders: string[] = [];
    for (const item of found) {
      if (!item) continue;
      const { entry, stats } = item;
      const relative = folder ? `${folder}/${entry.name}` : entry.name;
      const isDirectory = stats.isDirectory();
      const skipped = entry.name === 'node_modules'
        || (!folder && (entry.name.startsWith('.') || PROJECT_FILES_SKIPPED_ROOT_FOLDERS.has(entry.name)));
      if (isDirectory && skipped) continue;
      items.push({ name: entry.name, path: relative, size: stats.size, modifiedTime: stats.mtime, isDirectory });
      if (isDirectory) subfolders.push(relative);
    }
    await Promise.all(subfolders.map((subfolder) => scan(subfolder, inside)));
  };
  await scan('', new Set());
  return items;
}

/**
 * True for a file the game loads as data, not code: a scene, prefab or project file, or anything under an `assets`
 * folder. Build output and tool folders (`.dist`, `dist`, hidden root folders, `node_modules`) are not the game's.
 */
function isGameContent(file: string): boolean {
  const relative = projectRelative(file);
  const notTheGames = relative.startsWith('.') || relative.startsWith('dist/') || relative.split('/').includes('node_modules');
  return !notTheGames
    && (/\.genesys-[a-z]+$/.test(relative) || relative.startsWith('assets/') || /^packs\/[^/]+\/assets\//.test(relative));
}

/**
 * Hot reload's link to the dev page: defines `import.meta.env.GENESYS_HOT_RELOAD`, which `scripts/genesys/dev/launcher.ts`
 * checks, and serves the project's files at {@link DEV_PROJECT_FILES_URL}. The list is kept until a file or folder is
 * added or removed, and the browser asks again with its ETag, so an unchanged list is not sent twice. A scene, prefab,
 * project file or asset that changes reloads the page, as a code edit does.
 */
export function genesysDevProjectFiles() {
  let projectSetsEsbuild = false;
  return {
    name: 'genesys-dev-project-files',
    apply: 'serve' as const,
    config(config: { esbuild?: unknown }) {
      projectSetsEsbuild = config.esbuild !== undefined && config.esbuild !== false;
      // `__NCE_DEV__` stays undefined, as in any unbundled run: a game with the NCE runtime keeps its dev hooks, as
      // `dev-hooks.ts` intends for a development server. Only the built bundle defines it as `false`.
      return { define: { 'import.meta.env.GENESYS_HOT_RELOAD': 'true' } };
    },
    configResolved(config: { logger: { warn(message: string): void } }) {
      if (projectSetsEsbuild) {
        config.logger.warn('[genesys] --hot-reload transforms TypeScript with Oxc, so the esbuild options in vite.config.ts are not applied: set the matching oxc options.');
      }
    },
    configureServer(server: DevServer) {
      // With watching off no event says the list changed, so it is listed again on each request.
      const cache = server.config.server.watch !== null;
      let listing: Promise<{ body: string; etag: string }> | undefined;
      let reloadTimer: ReturnType<typeof setTimeout> | undefined;
      server.watcher.on('all', (event, file) => {
        // A file or folder added or removed changes the list; an edit only changes a size or date, which the list leaves
        // as they were.
        if (event === 'add' || event === 'unlink' || event === 'addDir' || event === 'unlinkDir') listing = undefined;
        if ((event === 'change' || event === 'add' || event === 'unlink') && isGameContent(file)) {
          // One reload for a save that writes several files.
          clearTimeout(reloadTimer);
          reloadTimer = setTimeout(() => server.ws.send({ type: 'full-reload' }), 100);
        }
      });
      server.middlewares.use(DEV_PROJECT_FILES_URL, (req, res) => {
        const current = (cache ? listing : undefined) ?? listProjectFiles().then((items) => {
          const body = JSON.stringify(items);
          return { body, etag: `"${createHash('sha1').update(body).digest('base64url')}"` };
        });
        if (cache) listing = current;
        current.then(
          ({ body, etag }) => {
            res.setHeader('ETag', etag);
            res.setHeader('Cache-Control', 'no-cache');
            if (req.headers['if-none-match'] === etag) {
              res.statusCode = 304;
              res.end();
              return;
            }
            res.setHeader('Content-Type', 'application/json');
            res.end(body);
          },
          (error: unknown) => {
            if (listing === current) listing = undefined;
            res.statusCode = 500;
            res.end(String(error));
          },
        );
      });
    },
  };
}
