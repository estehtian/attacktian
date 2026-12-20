/**
 * Static facade over the serialization dumper and loader: exports nodes and resources to JSON, loads, imports or
 * duplicates them back, and scans or rewrites serialized data. Called by `GameLoop` and the editor.
 *
 * @gotcha The editor flag on `loadNode`, `loadNodeSync` and `importObject` defaults to off, which drops
 * editor-only properties, while `duplicateNode` and `duplicateComponent` default it to on.
 * @gotcha The `prefabs` argument of `loadNode` and `loadNodeSync` is written into the global `PrefabManager` cache,
 * overwriting entries with the same path for every later load.
 * @see PrefabManager - the prefab data cache that loads read from.
 *
 * @module
 */

import { Level } from '../game/Level.js';
import { Prefab } from '../game/Prefab.js';
import { ObjectFlags, SceneNode } from '../nodes/SceneNode.js';
import { logger } from '../utils/Logger.js';
import { createDumper, createLoader } from '../utils/serialization/factories.js';
import { prepareSerializedDataForLoad } from '../utils/serialization/migrate/internal.js';
import { PrefabManager } from '../utils/serialization/prefabManager.js';
import { DumperFlags, LoaderFlags } from '../utils/serialization/types.js';

import { ClassRegistry } from './ClassRegistry.js';
import {
  cloneActorWithNewUUIDs,
  cloneForDuplication,
  collectAssetPathMatches,
  collectClassNameMatches,
  collectPrefabPathsFromSerializedData,
  readRootClassFromSerializedData as readRootClassFromSerializedDataHelper,
  remapSerializedUuids as remapSerializedUuidsInClone,
  rewriteAssetPathsInClone,
} from './serializedDataHelpers.js';

import type { AssetPathReference, ClassNameReference } from './serializedDataHelpers.js';
import type { GameMode } from '../game/GameMode.js';
import type { World } from '../game/World.js';
import type { Resource } from '../utils/ResourceManager.js';
import type { SerializedData } from '../utils/serialization/types.js';
import type { Material } from 'three';

export type { AssetPathReference, ClassNameReference } from './serializedDataHelpers.js';

/**
 * Checks if an object is a valid GameMode instance by checking its class registration.
 * This avoids the circular dependency from importing GameMode as a value.
 */
function isValidGameMode(obj: unknown): obj is GameMode {
  if (!obj || typeof obj !== 'object') return false;
  const className = ClassRegistry.getClassOrConstructorName(obj);
  if (!className) return false;
  // Check if it's registered as a GameMode or has GameMode in its class chain
  const GameModeClass = ClassRegistry.getClass('ENGINE.GameMode');
  if (!GameModeClass) return false;
  return obj instanceof GameModeClass;
}

/**
 * Scene resources configuration.
 *
 * @public @derived reachable
 */
export interface SceneResources {
  navMesh?: {
    path: string;
  };
  navMeshSettings?: {
    path: string;
  };
}

/**
 * World settings configuration.
 *
 * @internal @derived
 */
export interface WorldSettings {
  gameModeClass?: string; // Class name to instantiate
}

class WorldSerializationContext {
  // Loading context state
  private isEditor: boolean = false;

  /**
   * Exports an object to a serializable format.
   * @param object - The object to export
   * @param asPrefab - When true, serializes as a prefab template (strips placement transform, full children snapshot).
   * @param inlineToPrefab - When true, exports as inline variant of the parent prefab.
   * @returns The serialized object
   */
  public exportObject(object: object, asPrefab: boolean, inlineToPrefab: boolean = false): SerializedData {
    const flags = (
      DumperFlags.None
      | (asPrefab ? DumperFlags.AsPrefab : 0)
      | (inlineToPrefab ? DumperFlags.Inline : 0)
      | (object instanceof Prefab ? DumperFlags.AsPrefab : 0)
    );
    const dumper = createDumper({ flags });
    return dumper.dump(object);
  }

  // Loading methods
  /** Sets whether the context is in editor mode */
  public setEditorMode(isEditor: boolean): void {
    this.isEditor = isEditor;
  }

  private seedPrefabManager(prefabs: Record<string, SerializedData>): void {
    for (const [prefabPath, prefabData] of Object.entries(prefabs)) {
      // PrefabManager migrates outdated documents on cache.
      PrefabManager.setPrefabData(prefabPath, prefabData);
    }
  }

  /**
   * Loads a world root from serialized data.
   * @param prefabs - A map of prefab names to their serialized data
   */
  public async loadNode<T extends SceneNode = SceneNode>(
    data: SerializedData,
    prefabs: Record<string, SerializedData> = {},
  ): Promise<T | null> {
    data = prepareSerializedDataForLoad(data);

    this.seedPrefabManager(prefabs);
    const loader = createLoader({
      flags: this.isEditor ? LoaderFlags.None : LoaderFlags.WithoutEditor,
      reconcilePrefabInstanceChildren: true,
    });
    return await loader.loadAsync(data) as T;
  }

  /**
   * Loads a world root from serialized data, synchronous version.
   * @param prefabs - A map of prefab names to their serialized data
   */
  public loadNodeSync<T extends SceneNode = SceneNode>(
    data: SerializedData,
    prefabs: Record<string, SerializedData> = {},
  ): T | null {
    data = prepareSerializedDataForLoad(data);

    this.seedPrefabManager(prefabs);
    const loader = createLoader({
      flags: this.isEditor ? LoaderFlags.None : LoaderFlags.WithoutEditor,
      reconcilePrefabInstanceChildren: true,
    });
    return loader.load(data) as T;
  }

  /**
   * Loads world data into an existing world instance.
   * @returns The Level containing all loaded world-root nodes
   */
  public async loadWorld(world: World, data: SerializedData): Promise<Level> {
    data = prepareSerializedDataForLoad(data);

    const existingRoots = new Set(world.getRootNodes());
    const loader = createLoader({
      flags: this.isEditor ? LoaderFlags.None : LoaderFlags.WithoutEditor,
      reconcilePrefabInstanceChildren: true,
    });
    await loader.loadToInstanceAsync(data, world);
    const loadedNodes = world.getRootNodes().filter(node => !existingRoots.has(node));
    for (const node of loadedNodes) {
      node.setFlags(ObjectFlags.ScenePlaced);
    }
    return new Level(world, loadedNodes);
  }

  /** Imports an object from serialized data */
  public importObject(data: SerializedData): unknown {
    data = prepareSerializedDataForLoad(data);

    const loader = createLoader({ flags: this.isEditor ? LoaderFlags.None : LoaderFlags.WithoutEditor });
    return loader.load(data);
  }
}

/**
 * Handles loading and parsing of world data into the engine.
 *
 * @public
 */
export class WorldSerializer {
  /**
   * Exports an object to a serializable format.
   */
  public static exportObject(object: object): SerializedData {
    return new WorldSerializationContext().exportObject(object, false);
  }

  /**
   * Serializes a material as regular serialized data.
   */
  public static serializeMaterial(material: Material): SerializedData {
    return WorldSerializer.exportObject(material);
  }

  /**
   * Serializes a resource instance as regular serialized data.
   */
  public static serializeResource(resource: Resource): SerializedData {
    return WorldSerializer.exportObject(resource);
  }

  /**
   * Loads a world root from serialized data.
   * @param prefabs - A map of prefab names to their serialized data
   */
  public static async loadNode<T extends SceneNode = SceneNode>(
    data: SerializedData,
    prefabs: Record<string, SerializedData> = {},
    isEditor?: boolean,
  ): Promise<T | null> {
    const context = new WorldSerializationContext();
    context.setEditorMode(isEditor ?? false);
    return context.loadNode<T>(data, prefabs);
  }

  /**
   * Loads a world root from serialized data, synchronous version.
   *
   * @gotcha Cannot fetch prefabs: a referenced prefab missing from `prefabs` and the `PrefabManager` cache is
   * unresolvable, unlike in `loadNode`.
   * @param prefabs - A map of prefab names to their serialized data. It must be provided if data contains a prefabName
   */
  public static loadNodeSync<T extends SceneNode = SceneNode>(
    data: SerializedData,
    prefabs: Record<string, SerializedData> = {},
    isEditor?: boolean,
  ): T | null {
    const context = new WorldSerializationContext();
    context.setEditorMode(isEditor ?? false);
    return context.loadNodeSync<T>(data, prefabs);
  }

  /**
   * Duplicates a world root by export -> UUID remap -> reload.
   *
   * @gotcha Any failure is logged as a warning and swallowed: the result is null, not an exception.
   */
  public static duplicateNode<T extends SceneNode = SceneNode>(
    node: T,
    prefabs: Record<string, SerializedData> = {},
    isEditor: boolean = true
  ): T | null {
    try {
      const serializedData = WorldSerializer.exportObject(node);
      const duplicatedData = cloneForDuplication(serializedData) as SerializedData;
      return WorldSerializer.loadNodeSync<T>(
        duplicatedData,
        prefabs,
        isEditor
      );
    } catch (error) {
      logger.warn('[WorldSerializer] Failed to duplicate node', error);
      return null;
    }
  }

  /**
   * Duplicates a scene component by export -> UUID remap -> import.
   */
  public static duplicateComponent(
    component: SceneNode,
    isEditor: boolean = true
  ): SceneNode | null {
    try {
      const serializedData = WorldSerializer.exportObject(component);
      const duplicatedData = cloneForDuplication(serializedData) as SerializedData;
      const duplicatedComponent = WorldSerializer.importObject(
        duplicatedData,
        isEditor
      );
      return duplicatedComponent instanceof SceneNode ? duplicatedComponent : null;
    } catch (error) {
      logger.warn('[WorldSerializer] Failed to duplicate component', error);
      return null;
    }
  }



  /**
   * Extracts world settings from serialized world data.
   * @returns The world settings, or null if none specified
   */
  private static getWorldSettings(sceneData: SerializedData): WorldSettings | null {
    if (sceneData.$root && typeof sceneData.$root === 'object' && !Array.isArray(sceneData.$root)) {
      const rootRecord = sceneData.$root as Record<string, unknown>;
      const settings = rootRecord.settings;
      if (settings && typeof settings === 'object' && !Array.isArray(settings)) {
        return settings as WorldSettings;
      }
    }

    return null;
  }

  /**
   * Extracts and instantiates the GameMode from scene data.
   * Call this before creating the World to get the GameMode for WorldOptions.
   * @returns The instantiated GameMode, or null if none specified in scene
   */
  public static extractGameMode(sceneData: SerializedData): GameMode | null {
    const settings = WorldSerializer.getWorldSettings(sceneData);

    if (settings?.gameModeClass) {
      try {
        const GameModeClass = ClassRegistry.getClass(settings.gameModeClass);
        if (!GameModeClass) {
          logger.warn(`[WorldSerializer] GameMode class not found: ${settings.gameModeClass}`);
          return null;
        }
        const gameModeFactory = GameModeClass as unknown as { create: (options?: object) => unknown };
        const gameMode = gameModeFactory.create({});
        // Validate that the instantiated object is a valid GameMode
        if (!isValidGameMode(gameMode)) {
          logger.warn(`[WorldSerializer] Class ${settings.gameModeClass} is not a valid GameMode`);
          return null;
        }
        logger.log(`[WorldSerializer] Extracted GameMode from scene: ${settings.gameModeClass}`);
        return gameMode;
      } catch (error) {
        logger.warn(`[WorldSerializer] Failed to instantiate GameMode class: ${settings.gameModeClass}`, error);
        return null;
      }
    }

    logger.log('[WorldSerializer] No GameMode found in scene settings');
    return null;
  }

  /**
   * Loads world data into an existing world instance.
   * Creates nodes and scene hierarchies based on the provided data.
   *
   * @param isEditor - When false (the default), editor-only nodes and `editorOnly` properties are skipped.
   * @returns The Level containing all loaded world-root nodes
   */
  public static async loadWorld(world: World, worldData: SerializedData, isEditor?: boolean): Promise<Level> {
    const context = new WorldSerializationContext();
    context.setEditorMode(isEditor ?? false);
    return context.loadWorld(world, worldData);
  }

  /** Imports an object from serialized data */
  public static importObject(objectData: SerializedData, isEditor?: boolean): unknown {
    const context = new WorldSerializationContext();
    context.setEditorMode(isEditor ?? false);
    return context.importObject(objectData);
  }

  /**
   * Root class for serialized prefab/node JSON: `$root.$bc` (including `$ref` + `$objects`) or legacy `class`.
   */
  public static readRootClassFromSerializedData(data: SerializedData): string | undefined {
    return readRootClassFromSerializedDataHelper(data);
  }

  /**
   * Lists prefab asset paths referenced by serialized graph data.
   */
  public static listPrefabPaths(data: SerializedData): string[] {
    return collectPrefabPathsFromSerializedData(data);
  }

  /**
   * Deep-clones `data` and assigns new UUIDs everywhere a `uuid` key appears (same as in-editor duplicate flow).
   */
  public static cloneWithNewUUIDs<T extends object>(data: T): T {
    return cloneActorWithNewUUIDs(data) as T;
  }

  /**
   * Deep-clones serialized data and rewrites `uuid` fields using `uuidMap` (from → to).
   */
  public static remapSerializedUuids<T extends object>(data: T, uuidMap: Record<string, string>): T {
    return remapSerializedUuidsInClone(data, uuidMap) as T;
  }

  /**
   * Recursively finds string values that match the asset `targetPath` (with `@project/` normalization).
   */
  public static scanAssetPathReferences(
    data: unknown,
    targetPath: string
  ): AssetPathReference[] {
    return collectAssetPathMatches(data, targetPath);
  }

  /**
   * Recursively finds class-name references (`$bc`, `$class`, or legacy `class`) whose value
   * equals `className`. Used to detect scenes/prefabs that depend on a JS class source file.
   */
  public static scanClassNameReferences(
    data: unknown,
    className: string
  ): ClassNameReference[] {
    return collectClassNameMatches(data, className);
  }

  /**
   * Returns a deep copy of `data` with all asset path string values matching `oldPath` rewritten
   * to `newPath` (including `@project/` normalization rules from the editor).
   */
  public static rewriteAssetPaths(
    data: unknown,
    oldPath: string,
    newPath: string
  ): unknown {
    return rewriteAssetPathsInClone(data, oldPath, newPath);
  }
}
