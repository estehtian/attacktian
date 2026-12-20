/**
 * EnemyNetSpawnerNode — place one in any scene whose enemies must exist online.
 *
 * Online, a node the server adds with a bare `world.add` never reaches the clients.
 * This MultiplayerSpawner journals every enemy it spawns, so every client (late joiners
 * too) builds the same enemy with the same node ids, and the server's replication then
 * drives it. EnemySpawner (enemy-spawner.ts) uses it whenever the game is connected;
 * single player keeps spawning with `world.add`, like the engine's own player spawning.
 *
 * Spawned enemies become siblings of this node, so keep it at the scene root.
 */

import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { FpsEnemyPawn } from './fps-enemy-pawn.js';

@ENGINE.GameClass()
export class EnemyNetSpawnerNode extends ENGINE.MultiplayerSpawner {

  /**
   * Server: spawn the enemy prefab at a world transform, on the server and on every client.
   * Resolves to null when the prefab does not load or is not an FpsEnemyPawn.
   */
  @ENGINE.SpawnMethod({ params: [{ netType: 'string' }, null, null, { netType: 'uint' }] })
  public async spawnEnemy(
    prefabPath: string,
    position: THREE.Vector3,
    rotation: THREE.Euler,
    index: number,
  ): Promise<FpsEnemyPawn | null> {
    const enemy = await ENGINE.spawnAsync<FpsEnemyPawn>(prefabPath, {
      position: position.clone(),
      rotation: rotation.clone(),
      withoutEditor: true,
    });
    if (!(enemy instanceof FpsEnemyPawn)) {
      console.error('[EnemyNetSpawnerNode] Prefab is not an FpsEnemyPawn:', prefabPath);
      return null;
    }
    enemy.name = enemyName(index);
    return enemy;
  }
}

/** Stable enemy node name; the same on the server and every client. */
export function enemyName(index: number): string {
  return `FpsEnemy_${index}`;
}

/** The scene's enemy spawner, or null when the scene has none. */
export function findEnemyNetSpawner(world: ENGINE.World): EnemyNetSpawnerNode | null {
  return world.getNode(EnemyNetSpawnerNode) ?? null;
}
