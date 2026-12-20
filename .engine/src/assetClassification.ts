/**
 * Pure asset-path classification shared by the editor and MCP: asset type strings, file-extension sets and
 * `classifyAssetPath`. Must stay free of React, MobX, Node `fs` and package-specific UI.
 *
 * @gotcha `classifyAssetPath` returns `AssetPathType.Json` for every unrecognised file, not an "unknown" value, and
 * any path containing the `@js-classes` folder name is `JsClass` whatever its extension.
 * @gotcha An otherwise unknown JSON file with two or more dots in its name (such as my.data.json) is classified
 * `Resource`, not `Json`.
 * @gotcha A new asset kind needs `classifyAssetPath`, `getAssetFileExtension` and `SUPPORTED_ASSET_EXTENSIONS`
 * updated together; they do not derive from one table.
 *
 * @module
 */

import { ANIMATION_CONFIG_RESOURCE_EXTENSION } from './animation/AnimationConfigResource.js';
import {
  BUILD_DATA_ZIP_EXT,
  JS_CLASSES_DIR_NAME,
  MATERIAL_EXTENSION,
  MESH_COMBINATION_FILE_EXT,
  NAVMESH_EXT,
  PREFAB_EXTENSION,
  SCENE_NAME_EXT,
  SKELETON_PROFILE_EXTENSION,
  VFX_EXTENSION,
} from './const.js';
import { AssetPath } from './storage/storageProvider.js';

/**
 * Canonical asset type strings shared across editor and MCP.
 *
 * @public
 */
export const AssetPathType = {
  Folder: 'folder',
  Model: 'model',
  Texture: 'texture',
  HDRI: 'hdri',
  Video: 'video',
  Audio: 'audio',
  Json: 'json',
  Scene: 'scene',
  Prefab: 'prefab',
  Material: 'material',
  Resource: 'resource',
  SourceCode: 'sourcecode',
  JsClass: 'jsclass',
  MeshCombination: 'mesh-combination',
  NavMesh: 'navmesh',
  LightmapBuildData: 'lightmap-build-data',
  VFX: 'vfx',
  AnimationConfig: 'animconfig',
  SkeletonProfile: 'skeletonprofile',
  Voxel: 'voxel',
} as const;

export type AssetPathType = (typeof AssetPathType)[keyof typeof AssetPathType];
/**
 * 3D mesh model file extensions (lowercase, no leading dot).
 *
 * @internal @derived
 */
export const MODEL_FILE_EXTENSIONS = [
  'glb', 'gltf', 'fbx',
  'usd', 'usda', 'usdc', 'usdz',
] as const;

const MODEL_FILE_EXTENSION_SET = new Set<string>(MODEL_FILE_EXTENSIONS);

/**
 * Audio file extensions (lowercase, no leading dot).
 * Chromium decodes mp3, wav, ogg, flac, aac, and m4a. aif and aiff are imported
 * and classified as audio, then baked to MP3 for published builds.
 *
 * @public
 */
export const AUDIO_FILE_EXTENSIONS = [
  'mp3', 'wav', 'ogg', 'flac', 'aac', 'm4a', 'aif', 'aiff',
] as const;

const AUDIO_FILE_EXTENSION_SET = new Set<string>(AUDIO_FILE_EXTENSIONS);

/**
 * Strip a model file extension from a display name.
 *
 * @public
 */
export const MODEL_FILE_NAME_PATTERN = /\.(glb|gltf|fbx|usd|usda|usdc|usdz)$/i;

/** @internal @derived */
export function isModelFileExtension(extension: string): boolean {
  return MODEL_FILE_EXTENSION_SET.has(extension.toLowerCase());
}

/** @public */
export function isModelAssetPath(assetPath: string): boolean {
  const lowerPath = AssetPath.withForwardSlashes(assetPath).toLowerCase();
  return MODEL_FILE_EXTENSIONS.some(ext => lowerPath.endsWith(`.${ext}`));
}

/**
 * Supported import extensions (lowercase, no leading dot), kept in sync with
 * {@link classifyAssetPath}.
 *
 * @internal @derived
 */
export const SUPPORTED_ASSET_EXTENSIONS = new Set([
  ...MODEL_FILE_EXTENSIONS,
  'png', 'jpg', 'jpeg', 'webp',
  'hdr', 'exr',
  'mp4', 'webm',
  ...AUDIO_FILE_EXTENSIONS,
  'vox',
  'ts', 'js', 'jsx', 'tsx',
  'json',
  'bin',
  SCENE_NAME_EXT.startsWith('.') ? SCENE_NAME_EXT.slice(1) : SCENE_NAME_EXT,
  MESH_COMBINATION_FILE_EXT.startsWith('.') ? MESH_COMBINATION_FILE_EXT.slice(1) : MESH_COMBINATION_FILE_EXT,
  NAVMESH_EXT.startsWith('.') ? NAVMESH_EXT.slice(1) : NAVMESH_EXT,
  BUILD_DATA_ZIP_EXT.startsWith('.') ? BUILD_DATA_ZIP_EXT.slice(1) : BUILD_DATA_ZIP_EXT,
]);

/** @public */
export function isSupportedAssetExtension(extension: string): boolean {
  return SUPPORTED_ASSET_EXTENSIONS.has(extension.toLowerCase());
}

/** @public @derived reachable */
export type ClassifyAssetPathOptions = {
  /** When true, returns {@link AssetPathType.Folder} without inspecting the path. */
  isDirectory?: boolean;
};

/**
 * Classify an asset path or file name into a shared asset type string.
 *
 * Matches editor `getAssetType` semantics: unknown files return `json`.
 *
 * @public
 */
export function classifyAssetPath(
  assetPathOrName: string,
  options: ClassifyAssetPathOptions = {},
): AssetPathType {
  if (options.isDirectory) {
    return AssetPathType.Folder;
  }

  const normalised = AssetPath.withForwardSlashes(assetPathOrName);
  if (normalised.includes(JS_CLASSES_DIR_NAME)) {
    return AssetPathType.JsClass;
  }

  const slashIndex = normalised.lastIndexOf('/');
  const name = slashIndex >= 0 ? normalised.slice(slashIndex + 1) : normalised;
  const lowerName = name.toLowerCase();
  const lastDot = name.lastIndexOf('.');
  const ext = lastDot !== -1 ? name.slice(lastDot + 1).toLowerCase() : '';

  if (isModelFileExtension(ext)) {
    return AssetPathType.Model;
  }
  if (ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'webp') {
    return AssetPathType.Texture;
  }
  if (ext === 'hdr' || ext === 'exr') {
    return AssetPathType.HDRI;
  }
  if (ext === 'mp4' || ext === 'webm') {
    return AssetPathType.Video;
  }
  if (AUDIO_FILE_EXTENSION_SET.has(ext)) {
    return AssetPathType.Audio;
  }
  if (ext === 'vox') {
    return AssetPathType.Voxel;
  }
  if (lowerName.endsWith(BUILD_DATA_ZIP_EXT)) {
    return AssetPathType.LightmapBuildData;
  }
  if (ext === (SCENE_NAME_EXT.startsWith('.') ? SCENE_NAME_EXT.slice(1) : SCENE_NAME_EXT)) {
    return AssetPathType.Scene;
  }
  if (ext === 'ts' || ext === 'js' || ext === 'jsx' || ext === 'tsx') {
    return AssetPathType.SourceCode;
  }
  if (ext === (MESH_COMBINATION_FILE_EXT.startsWith('.') ? MESH_COMBINATION_FILE_EXT.slice(1) : MESH_COMBINATION_FILE_EXT)) {
    return AssetPathType.MeshCombination;
  }
  if (ext === (NAVMESH_EXT.startsWith('.') ? NAVMESH_EXT.slice(1) : NAVMESH_EXT)) {
    return AssetPathType.NavMesh;
  }

  if (ext === 'json') {
    if (lowerName.endsWith(PREFAB_EXTENSION)) {
      return AssetPathType.Prefab;
    }
    if (lowerName.endsWith(MATERIAL_EXTENSION)) {
      return AssetPathType.Material;
    }
    if (lowerName.endsWith(VFX_EXTENSION)) {
      return AssetPathType.VFX;
    }
    if (lowerName.endsWith(ANIMATION_CONFIG_RESOURCE_EXTENSION)) {
      return AssetPathType.AnimationConfig;
    }
    if (lowerName.endsWith(SKELETON_PROFILE_EXTENSION)) {
      return AssetPathType.SkeletonProfile;
    }

    const dotCount = (lowerName.match(/\./g) ?? []).length;
    if (dotCount >= 2) {
      const beforeJson = lowerName.slice(0, -'.json'.length);
      const lastDotPos = beforeJson.lastIndexOf('.');
      if (lastDotPos > 0) {
        return AssetPathType.Resource;
      }
    }
    return AssetPathType.Json;
  }

  return AssetPathType.Json;
}

/**
 * Returns the longest known compound/simple extension for a file name, including the leading dot.
 * Falls back to the final `.ext` segment when no known compound suffix matches.
 *
 * @public
 */
export function getAssetFileExtension(fileName: string): string {
  const lower = fileName.toLowerCase();
  const knownSuffixes = [
    BUILD_DATA_ZIP_EXT,
    PREFAB_EXTENSION,
    MATERIAL_EXTENSION,
    VFX_EXTENSION,
    SKELETON_PROFILE_EXTENSION,
    ANIMATION_CONFIG_RESOURCE_EXTENSION,
    SCENE_NAME_EXT,
    MESH_COMBINATION_FILE_EXT,
    NAVMESH_EXT,
    ...MODEL_FILE_EXTENSIONS.map(ext => `.${ext}`),
    '.png', '.jpg', '.jpeg', '.webp',
    '.hdr', '.exr',
    '.mp4', '.webm',
    ...AUDIO_FILE_EXTENSIONS.map(ext => `.${ext}`),
    '.vox',
    '.ts', '.js', '.jsx', '.tsx',
    '.json',
  ].sort((a, b) => b.length - a.length);

  for (const suffix of knownSuffixes) {
    if (lower.endsWith(suffix.toLowerCase())) {
      return suffix.toLowerCase();
    }
  }

  const dotIndex = fileName.lastIndexOf('.');
  return dotIndex >= 0 ? fileName.slice(dotIndex).toLowerCase() : '';
}
