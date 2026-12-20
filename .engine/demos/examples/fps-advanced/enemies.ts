import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { ENEMY_CONFIG } from './const.js';

// ============================================================================
// TARGET ACTORS
// ============================================================================

// A simple test node represented by a cylinder for collision and a gltf model for visual representation.
export interface AdvancedFPSEnemyOptions extends ENGINE.PrimitiveNodeOptions {
  modelUrl?: string;
  maxHealth?: number;
}

@ENGINE.GameClass()
export class AdvancedFPSEnemy extends ENGINE.PrimitiveNode {
  constructor() {
    super();
    this.isRoot = true;
  }



  private healthNode!: ENGINE.CharacterStatsNode;
  private healthBarNode: ENGINE.UI3DNode | null = null;
  private healthBar: ENGINE.ProgressBar | null = null;
  public modelUrl: string = '';
  public maxHealth?: number;

  public override initialize(options?: AdvancedFPSEnemyOptions): void {
    const characterWidth = ENGINE.CHARACTER_WIDTH * 0.4;
    // Invisible cylinder contributes collider shape; node owns the Static body.
    const collisionNode = ENGINE.MeshNode.create({
      name: 'CollisionMesh',
      geometry: new THREE.CylinderGeometry(characterWidth, characterWidth, ENGINE.CHARACTER_HEIGHT),
      material: new THREE.MeshStandardMaterial({ color: ENGINE.Color.RED }),
      physicsOptions: {
        enabled: true,
        contributeToParentCollider: true,
      },
      visible: false
    });

    super.initialize({
      ...options,
      children: [collisionNode, ...(options?.children ?? [])],
      physicsOptions: {
        enabled: true,
        motionType: ENGINE.PhysicsMotionType.Static,
        collisionMeshType: ENGINE.CollisionMeshType.ConvexHull,
        collisionProfile: ENGINE.DefaultCollisionProfile.BlockAll,
        ...options?.physicsOptions,
      },
    });

    this.modelUrl = options?.modelUrl ?? this.modelUrl;
    this.maxHealth = options?.maxHealth ?? this.maxHealth;

    // use gltf mesh as visual representation
    const meshNode = ENGINE.ModelMeshNode.create({
      name: 'VisualMesh',
      position: new THREE.Vector3(0, -ENGINE.CHARACTER_HEIGHT/2, 0),
      modelUrl: this.modelUrl,
      castShadow: true,
      physicsOptions: {
        enabled: false,
        motionType: ENGINE.PhysicsMotionType.Static,
        collisionMeshType: ENGINE.CollisionMeshType.ConvexHull,
        collisionProfile: ENGINE.DefaultCollisionProfile.BlockAll
      }
    });

    // Add health node with configurable max health
    this.healthNode = ENGINE.CharacterStatsNode.create({
      name: 'HealthStats',
      maxHealth: this.maxHealth ?? ENEMY_CONFIG.HEALTH,
      healthRegen: 0, // Enemies don't regenerate health
      attackDamage: ENEMY_CONFIG.DAMAGE,
      attackRange: ENEMY_CONFIG.ATTACK_RANGE,
      speed: ENEMY_CONFIG.SPEED
    });

    // Add core nodes first
    this.add(meshNode, this.healthNode);
  }

  public override destroy(): void {
    this.healthBarNode?.destroy();
    this.healthBar?.destroy();
    this.healthBarNode = null;
    this.healthBar = null;

    super.destroy();
  }

  public override beginPlay(): boolean {
    if (!super.beginPlay()) {
      return false;
    }
    this.createHealthBarNode();

    return true;
  }

  /**
   * Create the health bar node using ProgressBar UI node
   */
  private async createHealthBarNode(): Promise<void> {
    const world = this.getWorld();
    if (!world?.uiManager) {
      console.error('No UIManager found for enemy:', this.name);
      return;
    }

    const healthBarWidth = 100;
    const healthBarHeight = 10;

    // Create the ProgressBar node
    this.healthBar = new ENGINE.ProgressBar(world.uiManager, {
      width: healthBarWidth,
      height: healthBarHeight,
      theme: 'health',
      animate: false,
      textDisplay: 'none',
      showBorder: true,
      borderWidth: 1,
      borderRadius: 3,
    });

    // Initialize the progress bar
    await this.healthBar.initialize();
    this.healthBar.setValue(this.healthNode.getCurrentHealth());
    this.healthBar.setMaxValue(this.healthNode.getMaxHealth());

    // Create UI3DNode that will manage the progress bar
    this.healthBarNode = ENGINE.UI3DNode.create({
      position: new THREE.Vector3(0, ENGINE.CHARACTER_HEIGHT * 0.8, 0),
      uiComponent: this.healthBar,
      hideWhenBehindCamera: true,
      clampToScreenBounds: true,
      screenMargin: 20,
      distanceScaling: {
        baseDistance: 10,
        minScale: 0.2,
        maxScale: 2
      }
    });

    this.add(this.healthBarNode);

    // Update health bar when health changes
    this.healthNode.onHealthChanged.add(() => {
      this.updateHealthBar();
    });
  }

  /**
   * Update the health bar UI to reflect current health
   */
  private updateHealthBar(): void {
    if (!this.healthBar) return;

    const currentHealth = this.healthNode.getCurrentHealth();
    const maxHealth = this.healthNode.getMaxHealth();

    this.healthBar.setValue(currentHealth);
    this.healthBar.setMaxValue(maxHealth);
  }
}
