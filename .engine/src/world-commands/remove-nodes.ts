/**
 * Utility module of the `WorldCommands` namespace that destroys nodes given by reference, or world-root nodes given
 * by UUID.
 *
 * @gotcha `removeNodesByUuids` matches world-root nodes only; the UUID of a child node is silently ignored.
 *
 * @module
 */
import type { World } from '../game/World.js';
import type { SceneNode } from '../nodes/SceneNode.js';


/** @public @derived namespace-member */
export function removeNodes(args: {
  nodes: SceneNode[];
}): void {
  for (const node of args.nodes) {
    node.destroy();
  }
}

/** @public @derived namespace-member */
export function removeNodesByUuids(args: {
  world: World;
  nodeIds: string[];
}): void {
  const nodeIdsSet = new Set(args.nodeIds);
  const nodes = args.world.getRootNodes().filter(node => nodeIdsSet.has(node.uuid));
  removeNodes({ nodes });
}
