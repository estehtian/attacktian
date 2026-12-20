import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { PICKUP_CONFIG } from './const.js';



// ============================================================================
// PICKUP NODES
// ============================================================================

export interface CoinCollectibleNodeOptions extends ENGINE.PickupNodeOptions {
  pointValue?: number;
}

@ENGINE.GameClass()
export class CoinCollectibleNode extends ENGINE.PickupNode {
  private pointValue: number = PICKUP_CONFIG.COIN_PICKUP.POINT_VALUE;



  public override initialize(options?: CoinCollectibleNodeOptions): void {
    super.initialize(options);
    this.pickupSoundUrl = PICKUP_CONFIG.COIN_PICKUP.SOUND_URL;
    this.pickupVolume = PICKUP_CONFIG.COIN_PICKUP.SOUND_VOLUME;
    this.pointValue = options?.pointValue ?? PICKUP_CONFIG.COIN_PICKUP.POINT_VALUE;
  }

  protected override onPickupInternal(collector: ENGINE.SceneNode): void {
    console.log(`[CoinCollectibleNode] Player collected ${this.pointValue} points!`);

    // Here you could emit an event or update a score system
    // For now, just log the collection

    // Call the base pickup behavior (destroy)
    super.onPickupInternal(collector);
  }
}

@ENGINE.GameClass()
export class CoinPickupNode extends ENGINE.SceneNode {
  constructor() {
    super();
    this.isRoot = true;
  }



  private lastHoverOffset: number = 0;

  public override initialize(options?: ENGINE.SceneNodeOptions): void {
    super.initialize(options);

    // Create the visual mesh node
    const meshNode = ENGINE.ModelMeshNode.create({
      name: 'CoinMesh',
      rotation: new THREE.Euler(Math.PI / 2, 0, 0),
      modelUrl: PICKUP_CONFIG.COIN_PICKUP.MODEL_URL,
      physicsOptions: {
        enabled: true,
        motionType: ENGINE.PhysicsMotionType.Static,
        density: 1,
        generateCollisionEvents: true,
        collisionMeshType: ENGINE.CollisionMeshType.ConvexHull,
        enableCCD: false,
        collisionProfile: ENGINE.DefaultCollisionProfile.Trigger
      }
    });
    meshNode.castShadow = true;
    meshNode.scale.setScalar(PICKUP_CONFIG.COIN_PICKUP.SCALE);

    // Add the pickup node
    const pickupNode = CoinCollectibleNode.create({
      name: 'CoinPickup',
      pointValue: PICKUP_CONFIG.COIN_PICKUP.POINT_VALUE
    });
    this.add(meshNode, pickupNode);
  }

  public override tickPrePhysics(deltaTime: number): void {
    super.tickPrePhysics(deltaTime);

    // Add hovering animation
    const time = this.getWorld()?.gameTime ?? 0;
    const hoverOffset = Math.sin(time * PICKUP_CONFIG.COIN_PICKUP.HOVER_SPEED) * PICKUP_CONFIG.COIN_PICKUP.HOVER_AMPLITUDE;
    this.position.y = this.position.y + hoverOffset - (this.lastHoverOffset ?? 0);
    this.lastHoverOffset = hoverOffset;
    this.rotation.y += PICKUP_CONFIG.COIN_PICKUP.ROTATION_SPEED * deltaTime;
  }
}

@ENGINE.GameClass()
export class HealthPickupNode extends ENGINE.SceneNode {
  constructor() {
    super();
    this.isRoot = true;
  }



  private lastHoverOffset: number = 0;

  public override initialize(options?: ENGINE.SceneNodeOptions): void {
    super.initialize(options);

    // Create the visual mesh node
    const meshNode = ENGINE.ModelMeshNode.create({
      name: 'HealthMesh',
      modelUrl: PICKUP_CONFIG.HEALTH_PICKUP.MODEL_URL,
      physicsOptions: {
        enabled: true,
        motionType: ENGINE.PhysicsMotionType.Static,
        density: 1,
        generateCollisionEvents: true,
        collisionMeshType: ENGINE.CollisionMeshType.ConvexHull,
        enableCCD: false,
        collisionProfile: ENGINE.DefaultCollisionProfile.Trigger
      }
    });
    meshNode.castShadow = true;
    meshNode.scale.setScalar(PICKUP_CONFIG.HEALTH_PICKUP.SCALE);

    // Add the pickup node
    const pickupNode = ENGINE.HealthPickupNode.create({
      name: 'HealthPickup',
      healAmount: PICKUP_CONFIG.HEALTH_PICKUP.HEAL_AMOUNT,
      sound: {
        volume: PICKUP_CONFIG.HEALTH_PICKUP.SOUND_VOLUME,
        maxDistance: PICKUP_CONFIG.HEALTH_PICKUP.SOUND_MAX_DISTANCE,
        pickupSoundUrl: PICKUP_CONFIG.HEALTH_PICKUP.SOUND_URL
      }
    });
    this.add(meshNode, pickupNode);
  }

  public override tickPrePhysics(deltaTime: number): void {
    super.tickPrePhysics(deltaTime);

    // Add hovering animation
    const time = this.getWorld()?.gameTime ?? 0;
    const hoverOffset = Math.sin(time * PICKUP_CONFIG.HEALTH_PICKUP.HOVER_SPEED) * PICKUP_CONFIG.HEALTH_PICKUP.HOVER_AMPLITUDE;
    this.position.y = this.position.y + hoverOffset - (this.lastHoverOffset ?? 0);
    this.lastHoverOffset = hoverOffset;
    this.rotation.y += PICKUP_CONFIG.HEALTH_PICKUP.ROTATION_SPEED * deltaTime;
  }
}
