/**
 * Public exports of `storage` and the folders below it. Generated from the `@public` tags by
 * `pnpm generate-public-api`; do not edit by hand. `./internal.ts` exports everything in the folder.
 *
 * @module
 */
import './internal.js';

export {
  AssetPath,
  AssetPathEncodeState,
  BAKED_ASSETS_MANIFEST_REL_PATH,
  BAKED_ASSETS_MANIFEST_VERSION,
  BakedAssetManifestIndex,
  isDistStorageRoot,
  normalizeLogicalAssetPath,
  parseBakedAssetsManifest,
  projectContext,
  projectInfo,
  ProjectInfo,
  remapLogicalAssetPath,
  resolveAssetPathsInText,
  resolvePath,
  scopedProjectContext,
  withAssetReloadQuery,
} from './internal.js';
export type {
  BakedAssetsManifest,
  FileItem,
  FileListResult,
  FileUploadOptions,
  IStorageProvider,
} from './internal.js';
