/**
 * Public exports of the root of `src` and the folders below it. Generated from the `@public` tags by
 * `pnpm generate-public-api`; do not edit by hand. `./internal.ts` exports everything in the folder.
 *
 * @module
 */
import './internal.js';

export * from './animation/public.js';
export * from './avatar/public.js';
export * from './chat/public.js';
export * from './csg/public.js';
export * from './entities/public.js';
export * from './game/public.js';
export * from './gameplay-sim/public.js';
export * from './host/public.js';
export * from './lightmapper/public.js';
export * from './multiplayer/public.js';
export * from './navigation/public.js';
export * from './nodes/public.js';
export * from './npc/behavior-tree/public.js';
export * from './physics/public.js';
export * from './play/public.js';
export * from './render/public.js';
export * from './runtime/public.js';
export * from './scripting/public.js';
export * from './storage/public.js';
export * from './systems/public.js';
export * from './ui/public.js';
export * from './utils/public.js';
export * from './vfx/public.js';
export * from './xr/public.js';

export {
  ASSET_INVENTORY_IGNORED_DIRS,
  assetPathsEqual,
  AssetPathType,
  ASSETS_FOLDER,
  AUDIO_FILE_EXTENSIONS,
  BUILD_DATA_ZIP_EXT,
  BUILT_PROJECT_FOLDER,
  CAMERA_FAR,
  CAMERA_FOV,
  CAMERA_NEAR,
  CHARACTER_HEIGHT,
  CHARACTER_JUMP_SPEED,
  CHARACTER_MASS,
  CHARACTER_MAX_SPEED,
  CHARACTER_WIDTH,
  classifyAssetPath,
  collectRenderStatsSummary,
  DEFAULT_CHARACTER_ANIMATION_CONFIG_URL,
  DEFAULT_CHARACTER_MODEL_URL,
  DEFAULT_GAME_BUNDLE_NAME,
  DEFAULT_GAME_NAME,
  DEFAULT_SCENE_KEY,
  DEFAULT_SERVER_PORT_MAX,
  DEFAULT_SERVER_PORT_MIN,
  DEFAULT_SERVER_SCENE_KEY,
  DEFAULT_SKYBOX_TEXTURE_URL,
  detectRenderStatsDevice,
  DISABLE_TEXTURE_FLIP,
  DRAWING_PIPELINE_KEY,
  ENGINE_PATH_PREFIX,
  ENGINE_VERSION_KEY,
  EXCLUDED_SCENES_FROM_BUILD_KEY,
  GAME_PROJECT_FILE_EXT,
  getAssetFileExtension,
  GROUND_SIZE,
  GROUND_UV_TILES_PER_UNIT,
  isModelAssetPath,
  isSupportedAssetExtension,
  isWritableProjectAssetRelativePath,
  JS_CLASSES_DIR_NAME,
  LEGACY_EXCLUDED_SCENES_FROM_BUILD_KEY,
  LIGHTING_TYPE_KEY,
  LOBBY_MATCH_TYPE,
  LOBBY_MAX_PLAYERS,
  LOBBY_SCENE_KEY,
  MATERIAL_EXTENSION,
  MaterialUtils,
  MESH_COMBINATION_FILE_EXT,
  MeshSocket,
  MODEL_FILE_NAME_PATTERN,
  NAVMESH_EXT,
  normaliseAssetPathForComparison,
  normaliseLogicalAssetPathInput,
  PACKAGE_NAME,
  PHYSICS_BACKEND_KEY,
  PREFAB_EXTENSION,
  PROJECT_PATH_PREFIX,
  QUALITY_TIER_KEY,
  readRendererStats,
  registerMetadata,
  RENDER_BUDGETS,
  SCENE_NAME_EXT,
  SCENE_REGISTRY_KEY,
  SerializationVersion,
  shouldIgnoreAssetInventoryDir,
  stripProjectPathPrefix,
  summariseRenderStats,
  toProjectRelativeAssetPath,
  toProjectScopedAssetPath,
  VFX_EXTENSION,
  WorldCommands,
} from './internal.js';
export type {
  ClassifyAssetPathOptions,
  EditorClassMeta,
  EditorPropertyChangedResult,
  GenericMaterialType,
  IDisposer,
  IEditorObject,
  ISceneEnvironmentSource,
  RenderBudgetProfile,
  RenderStatsCounts,
  RenderStatsDevice,
  RenderStatsSnapshotInput,
  RenderStatsSummary,
  RenderStatsSummaryOptions,
  RenderStatsTexture,
  RenderStatsWarning,
  SceneEnvironmentData,
} from './internal.js';
