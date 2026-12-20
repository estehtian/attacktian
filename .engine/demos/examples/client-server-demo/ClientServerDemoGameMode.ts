import * as ENGINE from '@gnsx/genesys.js';

import { findMovingCubeSpawner } from './MovingCubeSpawner.js';
import { PlayerPawn } from './PlayerPawn.js';
import { PlayerPawnController } from './PlayerPawnController.js';

/**
 * Custom GameMode for Client-Server Demo
 * Configures server to spawn PlayerPawn for each connecting player
 * Handles cube spawning logic for both standalone and multiplayer modes
 */
@ENGINE.GameClass()
export class ClientServerDemoGameMode extends ENGINE.GameMode {
  private cubeSpawnTimer: number = 0;
  private cubeSpawnInterval: number = 5; // Spawn a cube every 5 seconds
  private cubeCount: number = 0;

  constructor() {
    super();
  }

  public override initialize(options?: ENGINE.GameModeOptions): void {
    super.initialize({
      ...options,
      pawnFactory: async () => PlayerPawn.create(),
      playerControllerFactory: async () => PlayerPawnController.create(),
    });
  }

  /**
   * Called every frame to handle cube spawning
   * Spawns cubes in standalone mode or when running as server
   */
  public override tickPrePhysics(deltaTime: number): void {
    super.tickPrePhysics(deltaTime);

    // Only the server (or standalone play) spawns; clients receive cubes from the spawner.
    if (this.getWorld() && !ENGINE.NetRuntime.isClient()) {
      this.cubeSpawnTimer += deltaTime;
      if (this.cubeSpawnTimer >= this.cubeSpawnInterval) {
        this.cubeSpawnTimer = 0;
        this.spawnMovingCube();
      }
    }
  }

  /**
   * Spawn a moving cube through the scene's spawner, so clients receive it.
   */
  private spawnMovingCube(): void {
    const spawner = findMovingCubeSpawner(this.getWorld());
    if (!spawner) {
      console.warn('[TIER 3] No MovingCubeSpawner in the scene');
      return;
    }

    const pathOffset = this.cubeCount * (Math.PI * 2 / 3);
    this.cubeCount++;
    void spawner.spawnMovingCube(pathOffset);

    console.log(`[TIER 3] Spawned MovingCube #${this.cubeCount}`);
  }
}
