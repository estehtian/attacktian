import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { SHOTGUN_CONFIG, SMG_CONFIG, SNIPER_RIFLE_CONFIG, UI_CONFIG } from './const.js';

// Type alias for weapon nodes
export type WeaponNode = ENGINE.ProjectileWeaponNode | ENGINE.InstantHitWeaponNode;

// ============================================================================
// PROJECTILES
// ============================================================================

// Custom project class in case we need some custom behavior on hit.
@ENGINE.GameClass()
export class AdvancedFPSProjectile extends ENGINE.Projectile {

  protected override onHit(node: ENGINE.SceneNode, otherNode: ENGINE.SceneNode, event: ENGINE.CollisionEvent): void {
    super.onHit(node, otherNode, event);
    /*
    const axesHelper = new THREE.AxesHelper(0.5); // size
    const hitLocation = this.getWorldPosition();
    axesHelper.position.set(hitLocation.x, hitLocation.y, hitLocation.z);
    this.getWorld()?.add(axesHelper);
    */
  }
}

// ============================================================================
// WEAPONS
// ============================================================================

@ENGINE.GameClass()
export class AdvancedWeapon_SniperRifle extends ENGINE.InstantHitWeaponNode {

  public override initialize(options?: ENGINE.InstantHitWeaponOptions): void {
    super.initialize({
      // use sniper rifle model
      modelPath: SNIPER_RIFLE_CONFIG.MODEL_PATH,
      fireSoundUrl: SNIPER_RIFLE_CONFIG.FIRE_SOUND_URL,
      // slow fire rate for precision
      fireInterval: SNIPER_RIFLE_CONFIG.FIRE_INTERVAL,
      // sniper rifle is single fire
      isSingleFire: SNIPER_RIFLE_CONFIG.IS_SINGLE_FIRE,
      // model transform and fire spawn offset
      modelTransform: {
        position: new THREE.Vector3(
          SNIPER_RIFLE_CONFIG.MODEL_TRANSFORM.position.x,
          SNIPER_RIFLE_CONFIG.MODEL_TRANSFORM.position.y,
          SNIPER_RIFLE_CONFIG.MODEL_TRANSFORM.position.z
        ),
        rotation: new THREE.Euler(
          THREE.MathUtils.degToRad(SNIPER_RIFLE_CONFIG.MODEL_TRANSFORM.rotation.x),
          THREE.MathUtils.degToRad(SNIPER_RIFLE_CONFIG.MODEL_TRANSFORM.rotation.y),
          THREE.MathUtils.degToRad(SNIPER_RIFLE_CONFIG.MODEL_TRANSFORM.rotation.z)
        ),
        scale: new THREE.Vector3(
          SNIPER_RIFLE_CONFIG.MODEL_TRANSFORM.scale.x,
          SNIPER_RIFLE_CONFIG.MODEL_TRANSFORM.scale.y,
          SNIPER_RIFLE_CONFIG.MODEL_TRANSFORM.scale.z
        ),
      },
      fireSpawnOffset: new THREE.Vector3(
        SNIPER_RIFLE_CONFIG.FIRE_SPAWN_OFFSET.x,
        SNIPER_RIFLE_CONFIG.FIRE_SPAWN_OFFSET.y,
        SNIPER_RIFLE_CONFIG.FIRE_SPAWN_OFFSET.z
      ),
      // add a precise crosshair for sniper
      crosshairOptions: {
        size: UI_CONFIG.CROSSHAIR_SIZE_SNIPER,
        color: 'white',
        style: SNIPER_RIFLE_CONFIG.CROSSHAIR_STYLE
      },
      // instant hit weapon options
      damage: SNIPER_RIFLE_CONFIG.DAMAGE,
      range: SNIPER_RIFLE_CONFIG.RANGE,
      spread: SNIPER_RIFLE_CONFIG.SPREAD,
      // recoil options
      recoilOptions: SNIPER_RIFLE_CONFIG.RECOIL,
      // ammo management
      ammoCapacity: SNIPER_RIFLE_CONFIG.AMMO_CAPACITY,
      reloadTime: SNIPER_RIFLE_CONFIG.RELOAD_TIME,
      ...options,
    });
  }
}

@ENGINE.GameClass()
export class AdvancedWeapon_SMG extends ENGINE.ProjectileWeaponNode {

  public override initialize(options?: ENGINE.ProjectileWeaponOptions): void {
    const projectileOptions: ENGINE.WeaponProjectileOptions = {
      velocity: SMG_CONFIG.PROJECTILE.velocity,
      range: SMG_CONFIG.PROJECTILE.range,
      projectileLifespan: SMG_CONFIG.PROJECTILE.projectileLifespan,
      useOverlapCheck: false,
      destroyOnHit: true,
      geometry: new THREE.SphereGeometry(SMG_CONFIG.PROJECTILE.geometry.radius),
      material: new THREE.MeshStandardMaterial({ color: ENGINE.Color.YELLOW }),
      damageDealt: SMG_CONFIG.PROJECTILE.damageDealt,
    };

    super.initialize({
      // weapon model and sound
      modelPath: SMG_CONFIG.MODEL_PATH,
      fireSoundUrl: SMG_CONFIG.FIRE_SOUND_URL,
      // fire interval
      fireInterval: SMG_CONFIG.FIRE_INTERVAL,
      // this weapon is full auto
      isSingleFire: SMG_CONFIG.IS_SINGLE_FIRE,
      // model transform and projectile spawn offset
      modelTransform: {
        position: new THREE.Vector3(
          SMG_CONFIG.MODEL_TRANSFORM.position.x,
          SMG_CONFIG.MODEL_TRANSFORM.position.y,
          SMG_CONFIG.MODEL_TRANSFORM.position.z
        ),
        rotation: new THREE.Euler(
          THREE.MathUtils.degToRad(SMG_CONFIG.MODEL_TRANSFORM.rotation.x),
          THREE.MathUtils.degToRad(SMG_CONFIG.MODEL_TRANSFORM.rotation.y),
          THREE.MathUtils.degToRad(SMG_CONFIG.MODEL_TRANSFORM.rotation.z)
        ),
        scale: new THREE.Vector3(
          SMG_CONFIG.MODEL_TRANSFORM.scale.x,
          SMG_CONFIG.MODEL_TRANSFORM.scale.y,
          SMG_CONFIG.MODEL_TRANSFORM.scale.z
        ),
      },
      projectileSpawnOffset: new THREE.Vector3(
        SMG_CONFIG.PROJECTILE_SPAWN_OFFSET.x,
        SMG_CONFIG.PROJECTILE_SPAWN_OFFSET.y,
        SMG_CONFIG.PROJECTILE_SPAWN_OFFSET.z
      ),
      // add a crosshair
      crosshairOptions: {
        size: UI_CONFIG.CROSSHAIR_SIZE_SMG,
        color: 'white',
        style: SMG_CONFIG.CROSSHAIR_STYLE
      },
      // set projectile options
      projectileClass: AdvancedFPSProjectile,
      projectileOptions,
      // recoil options
      recoilOptions: SMG_CONFIG.RECOIL,
      // ammo management
      ammoCapacity: SMG_CONFIG.AMMO_CAPACITY,
      reloadTime: SMG_CONFIG.RELOAD_TIME,
      ...options,
    });
  }
}

@ENGINE.GameClass()
export class AdvancedWeapon_Shotgun extends ENGINE.ProjectileWeaponNode {

  public override initialize(options?: ENGINE.ProjectileWeaponOptions): void {
    const projectileOptions: ENGINE.WeaponProjectileOptions = {
      velocity: SHOTGUN_CONFIG.PROJECTILE.velocity,
      range: SHOTGUN_CONFIG.PROJECTILE.range,
      projectileLifespan: SHOTGUN_CONFIG.PROJECTILE.projectileLifespan,
      useOverlapCheck: false,
      destroyOnHit: true,
      geometry: new THREE.SphereGeometry(SHOTGUN_CONFIG.PROJECTILE.geometry.radius),
      material: new THREE.MeshStandardMaterial({ color: ENGINE.Color.RED }),
      damageDealt: SHOTGUN_CONFIG.PROJECTILE.damageDealt,
    };

    super.initialize({
      // use shotgun model
      modelPath: SHOTGUN_CONFIG.MODEL_PATH,
      fireSoundUrl: SHOTGUN_CONFIG.FIRE_SOUND_URL,
      // slower fire rate for shotgun
      fireInterval: SHOTGUN_CONFIG.FIRE_INTERVAL,
      // shotgun is single fire
      isSingleFire: SHOTGUN_CONFIG.IS_SINGLE_FIRE,
      // model transform and projectile spawn offset
      modelTransform: {
        position: new THREE.Vector3(
          SHOTGUN_CONFIG.MODEL_TRANSFORM.position.x,
          SHOTGUN_CONFIG.MODEL_TRANSFORM.position.y,
          SHOTGUN_CONFIG.MODEL_TRANSFORM.position.z
        ),
        rotation: new THREE.Euler(
          THREE.MathUtils.degToRad(SHOTGUN_CONFIG.MODEL_TRANSFORM.rotation.x),
          THREE.MathUtils.degToRad(SHOTGUN_CONFIG.MODEL_TRANSFORM.rotation.y),
          THREE.MathUtils.degToRad(SHOTGUN_CONFIG.MODEL_TRANSFORM.rotation.z)
        ),
        scale: new THREE.Vector3(
          SHOTGUN_CONFIG.MODEL_TRANSFORM.scale.x,
          SHOTGUN_CONFIG.MODEL_TRANSFORM.scale.y,
          SHOTGUN_CONFIG.MODEL_TRANSFORM.scale.z
        ),
      },
      projectileSpawnOffset: new THREE.Vector3(
        SHOTGUN_CONFIG.PROJECTILE_SPAWN_OFFSET.x,
        SHOTGUN_CONFIG.PROJECTILE_SPAWN_OFFSET.y,
        SHOTGUN_CONFIG.PROJECTILE_SPAWN_OFFSET.z
      ),
      // add a crosshair
      crosshairOptions: {
        size: UI_CONFIG.CROSSHAIR_SIZE_ASSAULT_RIFLE,
        color: 'white',
        style: SHOTGUN_CONFIG.CROSSHAIR_STYLE
      },
      // set projectile options
      projectileClass: AdvancedFPSProjectile,
      projectileOptions,
      // recoil options
      recoilOptions: SHOTGUN_CONFIG.RECOIL,
      // ammo management
      ammoCapacity: SHOTGUN_CONFIG.AMMO_CAPACITY,
      reloadTime: SHOTGUN_CONFIG.RELOAD_TIME,
      ...options,
    });
  }
}
