/**
 * Pure string helpers that normalise logical asset paths (`@project/...`, `@engine/...`, bare relative paths),
 * shared by the editor and SDK. Must stay free of Node `fs` and package-specific UI.
 *
 * @gotcha Nothing here touches the filesystem: `toProjectRelativeAssetPath` only rejects `..` segments, so callers
 * resolving real paths must still check containment themselves.
 * @gotcha `stripProjectPathPrefix` throws for a malformed prefix such as `@projectx/a` and passes `@engine/...`
 * through, so `toProjectRelativeAssetPath` returns an engine path as if it were project-relative.
 *
 * @module
 */

import {
  ASSETS_FOLDER,
  ENGINE_PATH_PREFIX,
  PROJECT_PATH_PREFIX,
} from './const.js';
import { AssetPath } from './storage/storageProvider.js';

const PROJECT_PREFIX = `${PROJECT_PATH_PREFIX}/`;
const ENGINE_PREFIX = `${ENGINE_PATH_PREFIX}/`;

/**
 * Normalise slashes, strip a leading `./`, and strip a single leading slash (including `/@project/...`).
 *
 * @public
 */
export function normaliseLogicalAssetPathInput(inputPath: string): string {
  let normalised = AssetPath.withForwardSlashes(inputPath.trim());
  while (normalised.startsWith('./')) {
    normalised = normalised.slice(2);
  }
  return AssetPath.removeLeadingSlash(normalised);
}

/**
 * Slash-normalise a path and prefix `@project/` when it is not already a logical alias
 * (`@project`, `@engine`, …). Preserves caller casing for write-back.
 *
 * @internal @derived
 */
export function toPrefixedLogicalAssetPath(path: string): string {
  const normalised = normaliseLogicalAssetPathInput(path);
  if (!normalised || normalised.startsWith('@')) {
    return normalised;
  }
  return `${PROJECT_PREFIX}${normalised}`;
}

/**
 * Identity key for asset-path equality: prefixed logical path, NFC, then lower-case.
 * NFC is compare-only so macOS decomposed vs precomposed names match.
 *
 * @public
 */
export function normaliseAssetPathForComparison(path: string): string {
  return toPrefixedLogicalAssetPath(path).normalize('NFC').toLowerCase();
}

/**
 * True when two strings refer to the same logical asset path.
 *
 * @public
 */
export function assetPathsEqual(a: string, b: string): boolean {
  if (a === b) {
    return true;
  }
  return normaliseAssetPathForComparison(a) === normaliseAssetPathForComparison(b);
}

/**
 * Strip a leading `@project/` prefix when present. Does not validate project escape.
 *
 * @public
 */
export function stripProjectPathPrefix(inputPath: string): string {
  const normalised = normaliseLogicalAssetPathInput(inputPath);
  if (!normalised.startsWith(PROJECT_PATH_PREFIX)) {
    return normalised;
  }
  AssetPath.validatePrefix(normalised, PROJECT_PATH_PREFIX);
  return AssetPath.removeLeadingSlash(normalised.slice(PROJECT_PATH_PREFIX.length));
}

/**
 * Convert project-relative, `@project/...`, or bare `assets/...` / `packs/...` inputs
 * into a canonical scoped `@project/...` path.
 *
 * Bare relative segments that are not already under `assets/` or `packs/` are placed
 * under `@project/assets/...` (material-parent style fallback).
 *
 * @public
 */
export function toProjectScopedAssetPath(
  inputPath: string,
  options: { fallbackUnderAssets?: boolean } = {},
): string {
  const fallbackUnderAssets = options.fallbackUnderAssets ?? true;
  const normalised = normaliseLogicalAssetPathInput(inputPath);
  if (!normalised) {
    return AssetPath.join(PROJECT_PATH_PREFIX, ASSETS_FOLDER);
  }

  if (normalised.startsWith(PROJECT_PREFIX) || normalised === PROJECT_PATH_PREFIX) {
    return normalised === PROJECT_PATH_PREFIX ? PROJECT_PATH_PREFIX : normalised;
  }

  if (normalised.startsWith(ENGINE_PREFIX) || normalised === ENGINE_PATH_PREFIX) {
    throw new Error(`Expected a project asset path, received engine path: ${normalised}`);
  }

  if (
    normalised === ASSETS_FOLDER
    || normalised.startsWith(`${ASSETS_FOLDER}/`)
    || normalised === 'packs'
    || normalised.startsWith('packs/')
  ) {
    return AssetPath.join(PROJECT_PATH_PREFIX, normalised);
  }

  if (!fallbackUnderAssets) {
    return AssetPath.join(PROJECT_PATH_PREFIX, normalised);
  }

  return AssetPath.join(PROJECT_PATH_PREFIX, ASSETS_FOLDER, normalised);
}

/**
 * Convert an input path to a project-relative path without `@project/`.
 * Returns null when the path is empty or escapes the project root via `..`.
 *
 * This helper is pure string normalisation — callers that resolve against a real
 * filesystem root should still use Node `path.resolve` / `path.relative` for
 * absolute-path containment checks.
 *
 * @public
 */
export function toProjectRelativeAssetPath(inputPath: string): string | null {
  const relative = stripProjectPathPrefix(inputPath);
  if (!relative) {
    return null;
  }

  const segments = relative.split('/').filter(segment => segment.length > 0);
  if (segments.some(segment => segment === '..')) {
    return null;
  }

  return segments.join('/');
}

/**
 * True when a project-relative path is under `assets/` or `packs/<pack>/`.
 *
 * @public
 */
export function isWritableProjectAssetRelativePath(relativePath: string): boolean {
  const normalised = AssetPath.withForwardSlashes(relativePath);
  if (!normalised || normalised.includes('..')) {
    return false;
  }
  if (normalised === ASSETS_FOLDER || normalised.startsWith(`${ASSETS_FOLDER}/`)) {
    return true;
  }
  return /^packs\/[^/]+(\/|$)/.test(normalised);
}

/**
 * Directory names that asset inventory scans should skip.
 *
 * @public
 */
export const ASSET_INVENTORY_IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  '.next',
  '.turbo',
  'coverage',
  '.intermediate',
  '.dist',
  '.built',
]);

/**
 * True when an inventory walk should skip this directory name.
 *
 * @public
 */
export function shouldIgnoreAssetInventoryDir(dirName: string): boolean {
  if (ASSET_INVENTORY_IGNORED_DIRS.has(dirName)) {
    return true;
  }
  // Skip hidden dirs except `.genesys` (project metadata may nest useful files).
  return dirName.startsWith('.') && dirName !== '.genesys';
}
