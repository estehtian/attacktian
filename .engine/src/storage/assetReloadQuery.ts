/**
 * Cache-busting utility that appends a genesysReload query parameter to asset URLs after a same-path overwrite, so
 * FileLoader/fetch skip bytes cached for the unversioned URL. `ResourceManager` bumps it on its cache invalidation.
 *
 * @gotcha Generations are keyed by the exact `AssetPath` initial path string: a differently spelled path to the same
 * file is not busted.
 *
 * @module
 */

// Every bump, global or per-path, takes the next value of one shared counter, so the latest bump always wins.
let lastReloadGeneration = 0;
let globalReloadGeneration = 0;
const reloadGenerationByPath = new Map<string, number>();

/**
 * Invalidates the cached URL of one logical path, or of every path when `logicalPath` is omitted.
 *
 * @internal @derived
 */
export function bumpAssetReloadGeneration(logicalPath?: string): void {
  lastReloadGeneration += 1;
  if (!logicalPath) {
    globalReloadGeneration = lastReloadGeneration;
    return;
  }
  reloadGenerationByPath.set(logicalPath, lastReloadGeneration);
}

/** @internal @derived */
export function getAssetReloadGeneration(logicalPath: string): number {
  return Math.max(reloadGenerationByPath.get(logicalPath) ?? 0, globalReloadGeneration);
}

/** @internal @derived */
export function resetAssetReloadGenerationForTests(): void {
  lastReloadGeneration = 0;
  globalReloadGeneration = 0;
  reloadGenerationByPath.clear();
}

/**
 * Returns `url` with `genesysReload=<generation>` added when `logicalPath` has been bumped, otherwise unchanged.
 *
 * @public
 */
export function withAssetReloadQuery(url: string, logicalPath: string): string {
  const generation = getAssetReloadGeneration(logicalPath);
  if (!url || generation <= 0) {
    return url;
  }
  if (/^https?:\/\//i.test(url)) {
    try {
      const parsed = new URL(url);
      parsed.searchParams.set('genesysReload', String(generation));
      return parsed.toString();
    } catch {
      // Fall through to string append.
    }
  }
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}genesysReload=${generation}`;
}
