import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { UI_CONFIG } from './const.js';
import { AdvancedFPSPlayerPawn } from './player.js';
import { AdvancedWeapon_Shotgun, AdvancedWeapon_SMG, AdvancedWeapon_SniperRifle } from './weapons.js';

import type { WeaponNode } from './weapons.js';

// ============================================================================
// PICKUP SYSTEM
// ============================================================================

// Weapon pickup nodes: equip the weapon, then the base hides the pickup and brings it back after `respawnTime`.
export interface WeaponPickupNodeOptions extends ENGINE.PickupNodeOptions {
  weaponClass: new() => WeaponNode;
}

@ENGINE.GameClass()
export class WeaponPickupNode extends ENGINE.PickupNode {
  public weaponClass!: new() => WeaponNode;

  public override initialize(options?: WeaponPickupNodeOptions): void {
    super.initialize({ destroyOnCollect: false, respawnTime: 10, ...options });
    this.pickupSoundUrl = '@engine/assets/sounds/pickup.mp3';
    this.pickupVolume = 0.8;
    this.weaponClass = options?.weaponClass ?? this.weaponClass;
  }

  public static createWeaponPickup(options: WeaponPickupNodeOptions): WeaponPickupNode {
    return WeaponPickupNode.create(options);
  }

  // eslint-disable-next-line custom/require-super-call -- the demo accepts its own pawn type instead of the base Pawn-only check
  protected override canPickup(node: ENGINE.SceneNode): boolean {
    // Only pawns can pick up weapons - check if it's an instance of Pawn or AdvancedFPSPlayerPawn
    const isPawn = node instanceof ENGINE.Pawn;
    const isAdvancedFPSPlayerPawn = node instanceof AdvancedFPSPlayerPawn;
    const canPickup = isPawn || isAdvancedFPSPlayerPawn;
    console.log(`[WeaponPickupNode] Can pickup check: ${node.constructor.name} (isPawn: ${isPawn}, isAdvancedFPSPlayerPawn: ${isAdvancedFPSPlayerPawn}) -> ${canPickup}`);
    return canPickup;
  }

  protected override onPickupInternal(collector: ENGINE.SceneNode): void {
    const player = collector as AdvancedFPSPlayerPawn;

    // Use the new setWeapon method which will handle the HUD update automatically
    // Must call initialize() and postLoad() after construction for the new node pattern
    const newWeapon = new this.weaponClass();
    newWeapon.initialize();
    newWeapon.postLoad();
    player.setWeapon(newWeapon);

    console.log(`[WeaponPickupNode] Player equipped ${this.weaponClass.name}`);

    // Plays the pickup sound and hides the pickup until it respawns.
    super.onPickupInternal(collector);
  }
}

export interface BaseWeaponPickupNodeOptions extends ENGINE.SceneNodeOptions {
  modelUrl?: string;
  weaponClass?: new() => WeaponNode;
}

// Base weapon pickup node with common functionality
export abstract class BaseWeaponPickupNode extends ENGINE.SceneNode {
  constructor() {
    super();
    this.isRoot = true;
  }

  private animationTimerId: number | null = null;
  protected modelUrl: string = '';
  protected weaponClass!: new() => WeaponNode;

  public override initialize(options?: BaseWeaponPickupNodeOptions): void {
    super.initialize(options);

    this.modelUrl = options?.modelUrl ?? this.modelUrl;
    this.weaponClass = options?.weaponClass ?? this.weaponClass;

    const meshNode = ENGINE.ModelMeshNode.create({
      name: 'PickupMesh',
      physicsOptions: {
        enabled: true,
        motionType: ENGINE.PhysicsMotionType.Static,
        collisionMeshType: ENGINE.CollisionMeshType.ConvexHull,
        collisionProfile: ENGINE.DefaultCollisionProfile.Trigger,
        generateCollisionEvents: true
      }
    });
    meshNode.castShadow = true;

    if (this.modelUrl && this.modelUrl.length > 0) {
      meshNode.modelUrl = this.modelUrl;
    }

    this.add(meshNode);

    // Create the pickup node
    if (this.weaponClass) {
      const pickupNode = WeaponPickupNode.createWeaponPickup({
        weaponClass: this.weaponClass,
        respawnTime: 5.0
      });
      this.add(pickupNode);
    }
  }

  public override beginPlay(): boolean {
    if (!super.beginPlay()) {
      return false;
    }
    this.addFloatingAnimation();

    return true;
  }

  public override endPlay(): boolean {
    if (!super.endPlay()) {
      return false;
    }
    if (this.animationTimerId !== null) {
      const world = this.getWorld();
      if (world) {
        world.timerSystem.clearTimer(this.animationTimerId);
      }
    }

    return true;
  }

  private addFloatingAnimation(): void {
    const world = this.getWorld();
    if (world) {
      const rootNode = this;
      const originalY = rootNode.position.y;

      this.animationTimerId = world.timerSystem.setInterval(() => {
        const time = Date.now() / 1000;
        const floatOffset = Math.sin(time * 2) * 0.1;
        rootNode.position.y = originalY + floatOffset;

        // Use quaternion rotation for smooth interpolation without jitter
        const rotationAngle = time * 0.5;
        rootNode.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotationAngle);
      }, UI_CONFIG.COMPASS_UPDATE_INTERVAL); // Use UI_CONFIG.COMPASS_UPDATE_INTERVAL
    }
  }
}

// SMG pickup node
@ENGINE.GameClass()
export class SMGPickupNode extends BaseWeaponPickupNode {
  public override initialize(options?: Omit<BaseWeaponPickupNodeOptions, 'modelUrl' | 'weaponClass'>): void {
    super.initialize({
      modelUrl: '@engine/assets/dev/models/Weapons/Rifle.glb',
      weaponClass: AdvancedWeapon_SMG,
      ...options,
    });
  }
}

// Shotgun pickup node
@ENGINE.GameClass()
export class ShotgunPickupNode extends BaseWeaponPickupNode {
  public override initialize(options?: Omit<BaseWeaponPickupNodeOptions, 'modelUrl' | 'weaponClass'>): void {
    super.initialize({
      modelUrl: '@engine/assets/dev/models/Weapons/Shotgun.glb',
      weaponClass: AdvancedWeapon_Shotgun,
      ...options,
    });
  }
}

// Sniper rifle pickup node
@ENGINE.GameClass()
export class SniperRiflePickupNode extends BaseWeaponPickupNode {
  public override initialize(options?: Omit<BaseWeaponPickupNodeOptions, 'modelUrl' | 'weaponClass'>): void {
    super.initialize({
      modelUrl: '@engine/assets/dev/models/Weapons/Sniper.glb',
      weaponClass: AdvancedWeapon_SniperRifle,
      ...options,
    });
  }
}
