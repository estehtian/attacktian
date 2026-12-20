/**
 * Engine-wide constants: character, camera and ground defaults, networking limits, serialization version, project
 * file names and `FeatureFlags`. The block after `CurrentSerializationVersion` is shared with downstream tools.
 *
 * @remarks
 * Most `*_EXT` and `*_EXTENSION` values include the leading dot. `@project` and `@engine` (`PROJECT_PATH_PREFIX`,
 * `ENGINE_PATH_PREFIX`) are virtual path roots, not folders.
 *
 * @module
 */
/** @public */
export const CHARACTER_HEIGHT = 1.8;
/** @public */
export const CHARACTER_WIDTH = 0.9;
/** @public */
export const CHARACTER_MASS = 10;
/** @public */
export const CHARACTER_MAX_SPEED = 5;
/**
 * Takeoff speed in m/s: about a 1.5 m apex under character gravity (9.81 x `simulatedGravityScale` 5).
 *
 * @public
 */
export const CHARACTER_JUMP_SPEED = 12;
/** @public */
export const GROUND_SIZE = 500;
/** @public */
export const GROUND_UV_TILES_PER_UNIT = 0.2;
/** @public */
export const CAMERA_FOV = 60;
/** @public */
export const CAMERA_NEAR = 0.1;
/** @public */
export const CAMERA_FAR = 2000;

/**
 * Seconds a client may send nothing (no PONG, no input) before the server removes it with reason `inactive`, as when
 * its network went away without a close. `ServerAuthorityNetWorld.isClientInactive` reports the same.
 *
 * @internal @derived
 */
export const NET_OBJECT_TTL_SEC = 30;
/**
 * Seconds between PING probes on each connection.
 *
 * @internal @derived
 */
export const NET_PING_INTERVAL_SEC = 1;
/**
 * Milliseconds between PING probes until the first PONG arrives. Until then the client's server-time estimate leaves
 * out the one-way delay; at the slow interval a lost first probe would leave it behind for another second.
 *
 * @internal @derived
 */
export const NET_PING_FIRST_INTERVAL_MS = 200;
/**
 * Oldest PING still eligible for an RTT sample. Unanswered probes older than
 * this are dropped on the next ping attempt.
 *
 * @internal @derived
 */
export const NET_PING_MAX_AGE_MS = 5000;
/**
 * Outstanding PINGs per connection. After expired probes are dropped, a new
 * ping is skipped until a slot frees. Live probes are not overwritten.
 *
 * @internal @derived
 */
export const NET_PING_MAX_IN_FLIGHT = 32;
/**
 * Hard cap on a single application packet (one `INetworkConnection.send` payload).
 * Constrained to ≤ 65535 by the WebTransport stream `uint16` length prefix.
 *
 * @internal @derived
 */
export const NET_MAX_PACKET_BYTES = 8192;
/**
 * Default client render / lag-compensation rewind offset in seconds.
 * Two intervals of the default 30 Hz replication send rate.
 *
 * @internal @derived
 */
export const DEFAULT_INTERPOLATION_DELAY_SEC = 2 / 30;

// Default multiplayer server port range
/** @public */
export const DEFAULT_SERVER_PORT_MIN = 7777;
/** @public */
export const DEFAULT_SERVER_PORT_MAX = 7780;

/** @public */
export const SerializationVersion = {
  Legacy: 0,
  V1: 1,
  V2: 2,
  /** Actor-as-root, Prefab document wrap / stamp rewrite. */
  V3: 3,
} as const;
export type SerializationVersion = typeof SerializationVersion[keyof typeof SerializationVersion];
/** @internal @derived */
export const CurrentSerializationVersion: SerializationVersion = SerializationVersion.V3;

/***
 * Below are constants not necessarily used by the engine code but they're defined here to be easily shared
 * between downstream projects
 *
 * @gotcha `PROJECT_PATH_PREFIX`, `BUILT_PROJECT_FOLDER`, `GAME_PROJECT_FILE_EXT` and `ENGINE_VERSION_KEY` keep their
 * literal types: the play host contract's bootstrap layout (`src/host/PlayHostEngine.ts`) checks them. Do not
 * annotate them as `string`.
 *
 * @public
 */
export const PROJECT_PATH_PREFIX = '@project';
/** @public */
export const ENGINE_PATH_PREFIX: string = '@engine';
/** @public */
export const DEFAULT_GAME_NAME: string = 'game.ts';
/** @public */
export const DEFAULT_GAME_BUNDLE_NAME: string = 'game.js';
/** @public */
export const BUILT_PROJECT_FOLDER = '.dist';
/** @public */
export const GAME_PROJECT_FILE_EXT = '.genesys-project';
/** @public */
export const DEFAULT_SCENE_KEY: string = 'defaultScene';
/** @public */
export const DEFAULT_SERVER_SCENE_KEY: string = 'defaultServerScene';
/**
 * `.genesys-project` key for the scene a lobby server loads: a dedicated server whose host reports the
 * {@link LOBBY_MATCH_TYPE} match type.
 *
 * @public
 */
export const LOBBY_SCENE_KEY: string = 'lobbyScene';
/**
 * `DedicatedServerHost.matchType` of a lobby server. A lobby server loads the {@link LOBBY_SCENE_KEY} scene.
 *
 * @public
 */
export const LOBBY_MATCH_TYPE: string = 'lobby';
/**
 * Players one lobby server holds. A platform limit, not a creator setting: more players than this
 * start another lobby instance.
 *
 * @public
 */
export const LOBBY_MAX_PLAYERS: number = 50;
/**
 * `.genesys-project` array of scene paths left out of `buildProject`, including Play.
 *
 * @public
 */
export const EXCLUDED_SCENES_FROM_BUILD_KEY: string = 'excludedScenesFromBuild';
/**
 * Previous name of {@link EXCLUDED_SCENES_FROM_BUILD_KEY}. Readers still accept it.
 *
 * @public
 */
export const LEGACY_EXCLUDED_SCENES_FROM_BUILD_KEY: string = 'excludeFromBuild';
/** @public */
export const ENGINE_VERSION_KEY = 'engineVersion';
/**
 * `.genesys-project` quality tier: `auto` (adaptive, the default), `low`, `medium` or `high`. A fixed tier pins what
 * `auto` resolves to for the whole game and stops the frame-time watchdog.
 *
 * @public
 */
export const QUALITY_TIER_KEY: string = 'qualityTier';
/**
 * `.genesys-project` physics backend (a `PhysicsEngine`): `rapier` (the default) or `jolt`. The game's levels run on
 * it, and so do the editor viewport's once the next scene opens. A game that sets `physicsBackend` in its game loop
 * options itself overrides it.
 *
 * @public
 */
export const PHYSICS_BACKEND_KEY: string = 'physicsBackend';
/**
 * `.genesys-project` WebGPU drawing pipeline (a `DrawingPipelineType`): `meshlet` (the default, experimental),
 * `visibilityBuffer` (experimental) or three's `standard`. The legacy `genesysMeshlet` reads as `meshlet` with {@link SCENE_REGISTRY_KEY} on.
 * Games read it when they start; the WebGL renderer ignores it.
 *
 * @public
 */
export const DRAWING_PIPELINE_KEY: string = 'drawingPipeline';
/**
 * `.genesys-project` switch (a boolean, on by default) feeding the `meshlet` and `visibilityBuffer` drawing pipelines
 * from a scene registry of the game's root scene instead of walking its graph each frame (experimental, see
 * `parseSceneRegistry`). Ignored with the `standard` pipeline and the WebGL renderer.
 *
 * @public
 */
export const SCENE_REGISTRY_KEY: string = 'sceneRegistry';
/**
 * `.genesys-project` WebGPU lighting system (a `LightingType`): `standard` (the default), `dynamic` or `clustered`. Games
 * read it when they start; the WebGL renderer ignores it.
 *
 * @public
 */
export const LIGHTING_TYPE_KEY: string = 'lightingType';
/** @internal @derived */
export const DEFAULT_GAME_MODE_KEY: string = 'defaultGameMode';
/** @public */
export const ASSETS_FOLDER: string = 'assets';
/** @public */
export const SCENE_NAME_EXT: string = '.genesys-scene';
/** @public */
export const NAVMESH_EXT: string = '.navmesh';
/**
 * Baked lightmap bundle placed beside the matching `.genesys-scene` file.
 *
 * @public
 */
export const BUILD_DATA_ZIP_EXT: string = '.build-data.zip';
/** @internal @derived */
export const DEFAULT_SCENE_NAME = `default${SCENE_NAME_EXT}`;

/** @public */
export const PREFAB_EXTENSION = '.prefab.json';
/** @public */
export const MATERIAL_EXTENSION = '.material.json';
/** @public */
export const VFX_EXTENSION = '.vfx.json';
/** @internal @derived */
export const SKELETON_PROFILE_EXTENSION = '.skeleton-profile.json';
/**
 * Mesh combination bake sidecar written beside source meshes.
 *
 * @public
 */
export const MESH_COMBINATION_FILE_EXT = '.genesys-mesh-comb';
/**
 * Virtual project folder that mirrors compiled JS class assets in the editor.
 *
 * @public
 */
export const JS_CLASSES_DIR_NAME = '@js-classes';


/**
 * @returns True when `path` refers to a prefab asset (`.prefab.json`).
 *
 * @internal @derived
 */
export function isPrefabPath(path: string): boolean {
  return path.endsWith(PREFAB_EXTENSION);
}

/** @internal @derived */
export const UNDEFINED_VALUE = '_udf_';
/** @public */
export const DISABLE_TEXTURE_FLIP = true;

/** @public */
export const PACKAGE_NAME: string = '@gnsx/genesys.js';
/** @public */
export const DEFAULT_SKYBOX_TEXTURE_URL: string = '@engine/assets/textures/skybox/citrus_orchard_road_puresky_2k.hdr';
/** @public */
export const DEFAULT_CHARACTER_MODEL_URL: string = '@engine/assets/character/mannequin.glb';
/** @public */
export const DEFAULT_CHARACTER_ANIMATION_CONFIG_URL: string = '@engine/assets/character/config/mannequin-default.animconfig.json';

/** @internal @derived */
export const FeatureFlags = {
  /** When enabled, MeshNode collapses the mesh into the parent component. */
  COLLAPSE_MESH_COMPONENT: false,
  /** When enabled, ModelMeshNode collapses the mesh into the parent component. */
  COLLAPSE_MODEL_MESH_COMPONENT: false,
  /**
   * Default for PrimitiveNode `contributeToParentCollider`: child colliders aggregate onto a physics-enabled
   * ancestor.
   */
  CONTRIBUTE_TO_PARENT_COLLIDER: false,
} as const;
