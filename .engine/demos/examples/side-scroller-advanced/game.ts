import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { Demo } from '../../launcher/demo-metadata.js';

import { GAME_CONFIG, LEVEL_CONFIG, LIGHTING } from './const.js';
import { SideScrollerGameMode } from './game-mode.js';

// ============================================================================
// GAME LOOP
// ============================================================================

// The main advanced side-scroller game class.
@Demo({ name: 'Side Scroller (Advanced)', color: '#009688' })
export class AdvancedSideScrollerGame extends ENGINE.BaseGameLoop {
  private gameMode: SideScrollerGameMode | null = null;

  constructor(container: HTMLElement) {
    super(container);
  }

  public override getWorldConfiguration(): ENGINE.WorldOptions {
    const superConfig = super.getWorldConfiguration();

    return {
      ...superConfig,
      // Use our custom SideScroller GameMode
      gameMode: SideScrollerGameMode.create({
        targetSections: GAME_CONFIG.TARGET_SECTIONS,
        chunkSize: LEVEL_CONFIG.CHUNK_SIZE,
        uiContainer: this.container
      })
    };
  }

  protected override async preStart(): Promise<void> {
    // Create basic lighting that's always present
    this.createLighting();

    // The GameMode will handle all gameplay spawning based on game state
    this.gameMode = this.world.gameMode as SideScrollerGameMode;
  }

  private createLighting(): void {
    // Create a directional light node
    const shadowCameraSize = 50;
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
      shadowCameraLeft: -shadowCameraSize,
      shadowCameraRight: shadowCameraSize,
      shadowCameraTop: shadowCameraSize,
      shadowCameraBottom: -shadowCameraSize,
    });

    directionalLight.lookAt(0, 0, 0);

    // Create an environment node
    const environment = ENGINE.SceneEnvironmentNode.create({
      isRoot: true,
      textureUrl: ENGINE.DEFAULT_SKYBOX_TEXTURE_URL,
    });

    // Add the light and environment node to the world
    this.world.add(directionalLight, environment);
  }
}