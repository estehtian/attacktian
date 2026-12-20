/**
 * Utility module of the `WorldCommands` namespace that spawns one root `ModelMeshNode` per GLTF descriptor and adds
 * it to a world.
 *
 * @gotcha Nodes are added to the world immediately; `placeGltfs` only resolves after every model has finished loading.
 *
 * @module
 */
import { ModelMeshNode, type ModelMeshNodeOptions } from '../nodes/visual/ModelMeshNode.js';

import type { ActorMiscInfo, Transform } from './common.js';
import type { World } from '../game/World.js';


/** @public @derived namespace-member */
export interface GltfArgs {
  path: string;
  transform?: Transform;
  miscInfo?: ActorMiscInfo; // Optional metadata for the node
}

/** @public @derived namespace-member */
export async function placeGltfs(args: {
  world: World;
  gltfs: GltfArgs[];
}): Promise<ModelMeshNode[]> {

  const promises: Promise<void>[] = [];
  const nodes: ModelMeshNode[] = [];

  for (const gltfArg of args.gltfs) {
    const options: ModelMeshNodeOptions = {
      isRoot: true,
      modelUrl: gltfArg.path,
    };

    const transform = gltfArg.transform;
    if (transform) {
      transform.position && (options.position = transform.position);
      transform.rotation && (options.rotation = transform.rotation);
      transform.scale && (options.scale = transform.scale);
    }

    const node = ModelMeshNode.create(options);

    if (gltfArg.miscInfo) {
      const { name, ...rest } = gltfArg.miscInfo;
      if (name) node.setName(name);
      Object.assign(node.editorData, rest);
    }

    args.world.add(node);
    promises.push(node.waitForLoad());
    nodes.push(node);
  }

  await Promise.all(promises);

  return nodes;
}
