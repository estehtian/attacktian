// `pnpm dev --hot-reload`: the dev server runs the game from its TypeScript sources, with no SDK build. The SDK's Vite
// config (`../vite.config.ts`) passes its own config through `withHotReload` only under the flag.
import path from 'path';

import { mergeConfig } from 'vite';

import { genesysDevGameEntry } from './game-entry.js';
import { PROJECT_ROOT } from './project.js';
import { genesysDevProjectFiles } from './project-files.js';
import { genesysDevPropertyMetadata } from './property-metadata.js';

import type { UserConfig } from 'vite';

/**
 * True under `pnpm dev --hot-reload`: `scripts/genesys/dev/start-vite.ts` sets this key on `globalThis` before it starts
 * Vite in its own process, where Vite loads this config. Nothing else sets it.
 */
export function isHotReload(): boolean {
  return (globalThis as Record<symbol, unknown>)[Symbol.for('genesys.dev.hotReload')] === true;
}

/**
 * The game bundle imports three by both names, `three` and `@gnsx/three`, and gets the engine's one copy for each. Under
 * hot reload Vite resolves the game's imports, so `@gnsx/three` is sent to `three` too: a second copy would have its own
 * TSL state.
 */
const THREE_ALIAS = { find: /^@gnsx\/three(?=\/|$)/, replacement: 'three' };

/**
 * `config` for hot reload: the game's sources served as its entry, the project's files read from the project folder,
 * and `src/game-data.ts` kept current. TypeScript goes through Oxc in place of `config`'s esbuild block.
 */
export function withHotReload(config: UserConfig): UserConfig {
  // Vite 8 ignores an `esbuild` block once `oxc` is set (and warns): Oxc below takes its place.
  const { esbuild: _replacedByOxc, ...base } = config;
  return mergeConfig(base, {
    // `decorator.legacy` is `experimentalDecorators`, as the SDK tsconfig sets it: Vite's per-file tsconfig lookup does
    // not apply it to `packs/*/src`, so a pack class reached the dev page with its decorators untransformed.
    oxc: {
      target: 'es2021',
      decorator: { legacy: true },
    },
    // Its own dependency cache: the cache is rebuilt whenever the config changes, so sharing one would make plain
    // `pnpm dev` optimize the dependencies again after each hot reload session.
    cacheDir: path.join(PROJECT_ROOT, 'node_modules', '.vite-hot-reload'),
    plugins: [genesysDevProjectFiles(), genesysDevGameEntry(), genesysDevPropertyMetadata()],
    // `mergeConfig` puts these aliases before the config's own.
    resolve: { alias: [THREE_ALIAS] },
    // The dev page imports the game's entry by a URL the dependency scan cannot follow: scan the game's sources too, so
    // their dependencies are optimized before the first page load instead of reloading it.
    optimizeDeps: { entries: ['index.html', 'src/**/*.ts', 'packs/*/src/**/*.ts'] },
    // No browser tab of its own: the coding agent starts this server and opens the URL it prints in its own browser
    // tool. A tab in the user's browser would run a second copy of the game. (`--open false` opens `/false`.)
    server: { open: false },
  });
}
