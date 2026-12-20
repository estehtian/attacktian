import fs from 'fs';
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

import { defineConfig } from 'vite';
import mkcert from 'vite-plugin-mkcert';

import { isHotReload, withHotReload } from './hot-reload/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const require = createRequire(path.join(PROJECT_ROOT, 'package.json'));

/**
 * Walks `<project>/packs/` and emits a `@packs/<name>` alias per installed pack
 * pointing at its `src/` directory.  Run at config-evaluation time so newly
 * installed packs are picked up on the next dev server / build invocation.
 */
function collectPackAliases(): { find: string; replacement: string }[] {
  const packsRoot = path.join(PROJECT_ROOT, 'packs');
  if (!fs.existsSync(packsRoot)) return [];
  const entries = fs.readdirSync(packsRoot, { withFileTypes: true });
  const aliases: { find: string; replacement: string }[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const srcDir = path.join(packsRoot, entry.name, 'src');
    // Skip packs that have no src/ directory (e.g. assets-only packs) to
    // avoid Vite emitting unresolvable alias warnings at dev/build time.
    if (!fs.existsSync(srcDir)) continue;
    aliases.push({
      find: `@packs/${entry.name}`,
      replacement: srcDir,
    });
  }
  return aliases;
}

/**
 * The engine imports Node's `path` (for example `GameRuntime.startGame` joins the project folder and the scene path).
 * In the browser it gets the engine's own POSIX `path` stand-in, the one its browser bundle uses. A plugin that
 * polyfills Node modules is not needed: `vite-plugin-node-polyfills` did this before, but its inject step parsed every
 * served file that mentions `process` (the 12 MB prebundled engine took more than 2 GB to serve) and broke the KTX2 and
 * Draco classic worker scripts.
 */
function enginePathPolyfillAlias(): { find: RegExp; replacement: string } {
  const engineEntry = require.resolve('@gnsx/genesys.js');
  const replacement = path.join(path.dirname(engineEntry), 'utils', 'browser-polyfills', 'path.js');
  if (!fs.existsSync(replacement)) {
    throw new Error(`[genesys] The engine's browser path module is missing: ${replacement}`);
  }
  return { find: /^(node:)?path$/, replacement };
}

const pathPolyfillAlias = enginePathPolyfillAlias();

type DepSourcemapTransformContext = {
  environment: {
    mode: string;
    depsOptimizer?: {
      isOptimizedDepFile(id: string): boolean;
    };
  };
};

/**
 * The dev server otherwise base64-inlines each prebundled dependency's source
 * map into the script response. V8 keeps that string for the life of the page.
 * A short external URL is fetched only when a debugger opens the script.
 */
function keepDepSourcemapsExternal() {
  return {
    name: 'keep-dep-sourcemaps-external',
    apply: 'serve' as const,
    enforce: 'post' as const,
    transform(this: DepSourcemapTransformContext, code: string, id: string) {
      if (this.environment.mode !== 'dev') return null;
      const file = id.split('?', 1)[0];
      if (!file.endsWith('.js')) return null;
      if (!this.environment.depsOptimizer?.isOptimizedDepFile(file)) return null;
      if (code.includes('sourceMappingURL=')) return null;
      if (!fs.existsSync(`${file}.map`)) return null;
      return {
        code: `${code}\n//# sourceMappingURL=${path.basename(file)}.map\n`,
        map: { mappings: '' },
      };
    },
  };
}

const sdkConfig = defineConfig({
  // Enable TypeScript support
  esbuild: {
    target: 'es2021',
  },

  plugins: [
    (mkcert as any)(),
    keepDepSourcemapsExternal(),
  ],

  // Configure module resolution
  resolve: {
    extensions: ['.ts', '.tsx', '.js', '.jsx', '.json'],
    alias: [pathPolyfillAlias, ...collectPackAliases()],
    // The game and the linked engine each resolve `three`. One copy keeps Genesys Object3D patches on play meshes.
    dedupe: ['three'],
  },

  // Configure the dev server
  server: {
    port: 3000,
    host: '0.0.0.0',
    open: true,
    // Enable CORS for asset loading
    cors: true,
    // Serve source maps for debugging
    fs: {
      // With pnpm's global store, or a linked engine, the engine sits outside the project. Allow its whole package:
      // the browser fetches its worker scripts (foliage, KTX2) from there by file path.
      allow: ['..', '.', path.dirname(require.resolve('@gnsx/genesys.js/package.json'))],
    }
  },

  // Configure build options
  build: {
    target: 'es2021',
    outDir: 'dist',
    sourcemap: true,
    rollupOptions: {
      input: {
        main: 'index.html',
      },
    },
  },

  // Enable source maps for debugging in development
  css: {
    devSourcemap: true,
  },
});

// `pnpm dev --hot-reload` runs the game from its sources (`hot-reload/`); otherwise this is the config as it is.
export default isHotReload() ? withHotReload(sdkConfig) : sdkConfig;
