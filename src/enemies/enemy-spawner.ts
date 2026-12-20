/**
 * EnemySpawner — spawn / teardown of FpsEnemyPawn instances at EnemySpawnPoints.
 *
 * Single player adds each enemy with `world.add`. Online (a dedicated server), enemies
 * go through the scene's EnemyNetSpawnerNode so every client builds them too; a scene
 * without one spawns no enemies online and says so. Spawning runs on the server only.
 */

import * as ENGINE from '@gnsx/genesys.js';
import type * as THREE from 'three';

import { EnemySpawnPointNode } from './enemy-spawn-point-node.js';
import { enemyName, findEnemyNetSpawner } from './enemy-net-spawner-node.js';
import type { FpsEnemyPawn } from './fps-enemy-pawn.js';

/** Horizontal ring offset (meters) between co-located spawnCount instances. */
const SPAWN_RING_RADIUS = 1.25;

export class EnemySpawner {
  private spawned: FpsEnemyPawn[] = [];

  public destroyAll(world: ENGINE.World): void {
    if (this.spawned.length === 0) return;
    const netSpawner = findEnemyNetSpawner(world);
    for (const enemy of this.spawned) {
      // A journaled enemy must leave through its spawner, so clients drop their copy too.
      if (!netSpawner?.despawnInstance(enemy)) {
        enemy.destroy();
      }
    }
    this.spawned = [];
  }

  public async spawnAll(world: ENGINE.World): Promise<number> {
    if (!ENGINE.NetRuntime.isServer()) return 0;

    // Re-entrant startGame / Play Again must not stack duplicates on top of live enemies.
    if (this.spawned.length > 0) {
      this.destroyAll(world);
    }

    const spawnPoints = world.getNodes(EnemySpawnPointNode);

    if (spawnPoints.length === 0) {
      console.warn('[EnemySpawner] No EnemySpawnPointNode actors found — no enemies will spawn.');
      return 0;
    }

    const netSpawner = ENGINE.NetRuntime.isStandalone() ? null : findEnemyNetSpawner(world);
    if (!ENGINE.NetRuntime.isStandalone() && !netSpawner) {
      console.warn('[EnemySpawner] Online scene has no EnemyNetSpawnerNode — place one so clients see enemies.');
      return 0;
    }

    let index = 0;
    for (const spawnPoint of spawnPoints) {
      const prefabPath = spawnPoint.getEnemyPrefabPath();
      if (!prefabPath) {
        console.warn('[EnemySpawner] EnemySpawnPointNode has no enemyPrefabPath — skipping.');
        continue;
      }

      const pos = spawnPoint.getWorldPosition();
      const rot = spawnPoint.getWorldRotation();
      const count = Math.max(1, spawnPoint.spawnCount);

      for (let i = 0; i < count; i++) {
        const spawnPos = pos.clone();
        if (count > 1) {
          const angle = (i / count) * Math.PI * 2;
          spawnPos.x += Math.cos(angle) * SPAWN_RING_RADIUS;
          spawnPos.z += Math.sin(angle) * SPAWN_RING_RADIUS;
        }

        try {
          const enemy = netSpawner
            ? await netSpawner.spawnEnemy(prefabPath, spawnPos, rot, index)
            : await this.spawnLocal(world, prefabPath, spawnPos, rot, index);
          if (enemy) {
            index++;
            this.spawned.push(enemy);
          }
        } catch (err) {
          console.error('[EnemySpawner] Failed to spawn enemy from prefab:', prefabPath, err);
        }
      }
    }

    return this.spawned.length;
  }

  /** Single player: instantiate the prefab and add it to the world. */
  private async spawnLocal(
    world: ENGINE.World,
    prefabPath: string,
    position: THREE.Vector3,
    rotation: THREE.Euler,
    index: number,
  ): Promise<FpsEnemyPawn> {
    const enemy = await ENGINE.spawnAsync<FpsEnemyPawn>(prefabPath, {
      position,
      rotation,
      withoutEditor: true,
    });
    enemy.name = enemyName(index);
    world.add(enemy);
    return enemy;
  }
}
