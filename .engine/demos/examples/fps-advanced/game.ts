
import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { Demo } from '../../launcher/demo-metadata.js';

import { GAME_CONFIG, LIGHTING } from './const.js';
import { FPSGameMode } from './game-mode.js';

// ============================================================================
// GAME LOOP
// ============================================================================

// The main game class.
@Demo({ name: 'FPS (Advanced)', color: '#E91E63' })
export class AdvancedFPSGame extends ENGINE.BaseGameLoop {
  constructor(container: HTMLElement) {
    super(container);
  }

  public override getWorldConfiguration(): ENGINE.WorldOptions {
    const superConfig = super.getWorldConfiguration();

    return {
      ...superConfig,
      // Use our custom FPS GameMode
      gameMode: FPSGameMode.create({
        enemyCount: GAME_CONFIG.ENEMY_COUNT,
        enemyModelUrl: GAME_CONFIG.ENEMY_MODEL_URL,
        enemyMaxHealth: GAME_CONFIG.ENEMY_MAX_HEALTH,
        endMatchDelay: GAME_CONFIG.END_MATCH_DELAY,
        uiContainer: this.container
      })
    };
  }

  protected override async preStart(): Promise<void> {
    // Create basic lighting and ground that are always present
    this.createLighting();
    this.createGround();

    // The GameMode will handle spawning gameplay nodes based on game state
  }

  private createLighting(): void {
    // create a directional light node
    const directionalLight = ENGINE.DirectionalLightNode.create({
      isRoot: true,
      position: new THREE.Vector3(
        LIGHTING.DIRECTIONAL_LIGHT_POSITION.x,
        LIGHTING.DIRECTIONAL_LIGHT_POSITION.y,
        LIGHTING.DIRECTIONAL_LIGHT_POSITION.z
      ),
      color: LIGHTING.DIRECTIONAL_LIGHT_COLOR,
      intensity: LIGHTING.DIRECTIONAL_LIGHT_INTENSITY,
      castShadow: true,
      shadowMapSize: 2048,
      shadowBias: 0,
      shadowNormalBias: 0.02,
      shadowNear: 0.5,
      shadowFar: 1000,
    });

    directionalLight.lookAt(0, 0, 0);

    // create an environment node
    const environment = ENGINE.SceneEnvironmentNode.create({
      isRoot: true,
      textureUrl: ENGINE.DEFAULT_SKYBOX_TEXTURE_URL,
    });

    // add the light and environment node to the world
    this.world.add(directionalLight, environment);
  }

  private createGround(): void {
    ENGINE.GameBuilder.createDefaultGround(this.world);
  }
}
