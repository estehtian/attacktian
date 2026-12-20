/**
 * Utility module of the `WorldCommands` namespace that loads prefab assets and adds each instantiated root node to a
 * world, or under a given parent node.
 *
 * @gotcha `placePrefabs` places prefabs one after another and throws on the first one that fails to load; prefabs
 * placed earlier stay in the world.
 *
 * @module
 */
import { instantiatePrefabAsync } from '../utils/serialization/prefab.js';

import type { Transform } from './common.js';
import type { World } from '../game/World.js';
import type { SceneNode } from '../nodes/SceneNode.js';

/** @public @derived namespace-member */
export interface PrefabArgs {
  path: string;
  transform?: Transform;
}

/** @public @derived namespace-member */
export async function placePrefabs(args: {
  world: World;
  prefabs: PrefabArgs[];
  parent?: SceneNode | null;
}): Promise<SceneNode[]> {
  const placed: SceneNode[] = [];

  for (const prefabArg of args.prefabs) {
    const root = await instantiatePrefabAsync(prefabArg.path, prefabArg.transform);
    if (!root) {
      throw new Error(`Failed to spawn prefab: ${prefabArg.path}`);
    }

    const parent = args.parent ?? null;
    if (parent) {
      parent.add(root);
    } else {
      args.world.add(root);
    }

    placed.push(root);
  }

  return placed;
}
