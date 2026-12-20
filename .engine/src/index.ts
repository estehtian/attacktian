/**
 * Public entry of `@gnsx/genesys.js`, for games, the editor and the SDK. `./public.ts` and the `public.ts` of each
 * folder list it; `pnpm generate-public-api` writes them from the `@public` tags. Everything else is in
 * `./internal.ts`, which the package does not export.
 *
 * @module
 */
export * from './public.js';
