import * as ENGINE from '@gnsx/genesys.js';

import { MovingCubeNode } from './MovingCubeNode.js';

/**
 * Spawner placed in both demo scenes. Replicated nodes made at runtime must come from a
 * `MultiplayerSpawner` so clients, including late joiners, build the same cube with the same node ids.
 */
@ENGINE.GameClass()
export class MovingCubeSpawner extends ENGINE.MultiplayerSpawner {
  @ENGINE.SpawnMethod()
  public async spawnMovingCube(pathOffset: number): Promise<MovingCubeNode | null> {
    return MovingCubeNode.create({ pathOffset });
  }
}

// Demos are not scanned by the property metadata generator, so the parameter metadata is written by hand.
ENGINE.registerGeneratedSpawnMethodMetadata(MovingCubeSpawner, 'spawnMovingCube', [{ netType: 'float' }]);

/** The world's cube spawner, or `null` when the scene has none. */
export function findMovingCubeSpawner(world: ENGINE.World | null | undefined): MovingCubeSpawner | null {
  return world?.getNodes(MovingCubeSpawner)[0] ?? null;
}
