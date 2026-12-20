/**
 * Node-only loader (uses the fs module) that reads the baked-asset manifest of a built dist folder into a
 * `BakedAssetManifestIndex`; `LocalStorageProvider` calls it, and the storage barrel does not re-export it.
 *
 * @gotcha Every failure (not a dist root, no file, bad JSON, invalid or empty manifest) returns null, so remapping
 * stays off silently.
 *
 * @module
 */

import fs from 'fs';
import path from 'path';

import { parseJson } from '../utils/Utils.js';

import {
  BAKED_ASSETS_MANIFEST_REL_PATH,
  BakedAssetManifestIndex,
  isDistStorageRoot,
  parseBakedAssetsManifest,
} from './bakedAssetManifest.js';


/**
 * Resolves the on-disk manifest path for a storage root, or null when absent.
 * Only checks the dist root itself — remapping is enabled for `.dist` storage only.
 */
export function resolveBakedAssetsManifestPath(storageRoot: string): string | null {
  if (!isDistStorageRoot(storageRoot)) {
    return null;
  }

  const manifestPath = path.join(storageRoot, ...BAKED_ASSETS_MANIFEST_REL_PATH.split('/'));
  if (!fs.existsSync(manifestPath)) {
    return null;
  }
  return manifestPath;
}

/** Loads a {@link BakedAssetManifestIndex} from a built dist folder, if present. */
export function tryLoadBakedAssetManifestIndex(storageRoot: string): BakedAssetManifestIndex | null {
  const manifestPath = resolveBakedAssetsManifestPath(storageRoot);
  if (!manifestPath) {
    return null;
  }

  try {
    const raw = fs.readFileSync(manifestPath, 'utf8');
    const manifest = parseBakedAssetsManifest(parseJson(raw));
    if (!manifest || Object.keys(manifest.mappings).length === 0) {
      return null;
    }
    return BakedAssetManifestIndex.fromManifest(manifest);
  } catch {
    return null;
  }
}
