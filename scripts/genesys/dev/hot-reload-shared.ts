// What the dev page (`hot-reload.ts`) shares with the SDK's hot reload Vite plugins (`.genesys/sdk/hot-reload/`) under
// `pnpm dev --hot-reload`. The plugins write the same values out, and a test keeps them in step.

/** Under hot reload the Vite config defines `import.meta.env.GENESYS_HOT_RELOAD` as `true` for the dev page. */
export const HOT_RELOAD_DEFINE = 'GENESYS_HOT_RELOAD';

/** The game's sources as one module, served by the Vite config under hot reload. */
export const DEV_GAME_ENTRY_URL = '/@genesys/dev-game-entry.ts';

/** The project's own files and folders, listed by the Vite config under hot reload. */
export const DEV_PROJECT_FILES_URL = '/@genesys/project-files.json';
