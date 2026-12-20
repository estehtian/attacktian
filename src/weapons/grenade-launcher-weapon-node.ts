/**
 * GrenadeLauncherWeaponNode - lobs a {@link GrenadeProjectileNode} that bursts on impact or when its
 * fuse runs out. Tuning comes from `GRENADE_LAUNCHER` in `const.ts`. The mesh is the rifle's
 * until the template has a launcher model.
 *
 * Online, the server fires the real grenade and the engine sends each client a cosmetic one.
 */

import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { GRENADE_LAUNCHER } from '../const.js';
import type { FpsWeapon } from './fps-weapon.js';
import { GrenadeProjectileNode } from './grenade-projectile-node.js';
import { LoadoutAmmo } from './weapon-ammo.js';
import { RIFLE_GRIP, WeaponGrip } from './weapon-grip.js';

@ENGINE.GameClass()
export class GrenadeLauncherWeaponNode extends ENGINE.ProjectileWeaponNode implements FpsWeapon {
  public readonly displayName: string = 'GL';
  public readonly tuning = GRENADE_LAUNCHER;

  public readonly onShot = new ENGINE.Delegate<[], void>();
  public readonly onAmmoChanged = new ENGINE.Delegate<[number, number], void>();

  public readonly ammo: LoadoutAmmo;
  public readonly grip: WeaponGrip;

  /** The server's reserve, sent to the owning client for the HUD. Written by `syncNetState`. */
  @ENGINE.property({ replicate: true, transient: true, hidden: true, net: { netType: 'uint', replicateTo: 'owner' } })
  protected netReserveAmmo: number = 0;

  /** Damage at the centre of each grenade's blast. */
  private splashDamage: number = GRENADE_LAUNCHER.splashDamage;

  /** Set by `consumeAmmo`, so `doFire` only reports shots that really left the barrel. */
  private isRoundSpent: boolean = false;

  constructor() {
    super();

    const tuning = GRENADE_LAUNCHER;
    this.fireInterval = tuning.fireInterval;
    this.isSingleFire = true;
    this.ammoCapacity = tuning.magazine;
    this.reloadTime = tuning.reloadTime;
    this.range = tuning.range;

    this.modelPath = '@project/assets/models/SM_Rifle.glb';
    this.modelTransform = {
      position: new THREE.Vector3(0.1, -0.1, -0.25),
      rotation: new THREE.Euler(0, THREE.MathUtils.degToRad(-90), 0),
    };
    this.fireSoundUrl = '@engine/assets/sounds/game-gun-short.mp3';
    this.recoilOptions = {
      weaponRecoilDistance: 0.15,
      weaponRecoilDuration: 0.15,
      weaponRecoilRotation: 0.06,
    };

    this.projectileClass = GrenadeProjectileNode;
    this.projectileOptions = {
      velocity: tuning.velocity,
      range: tuning.range,
      // The grenade's own fuse bursts it first; this only removes a grenade that never does.
      projectileLifespan: tuning.fuseSec + 1,
      useOverlapCheck: false,
      destroyOnHit: true,
      gravityScale: tuning.gravityScale,
      damageDealt: 0,
      geometry: new THREE.SphereGeometry(0.18),
      material: new THREE.MeshStandardMaterial({
        color: 0x3d8f3d,
        emissive: 0x1a4d1a,
        metalness: 0.4,
        roughness: 0.55,
      }),
    };
    this.projectileSpawnOffset = new THREE.Vector3(0, 0, -0.4);
    this.onProjectileFired.add((projectile) => {
      if (projectile instanceof GrenadeProjectileNode) projectile.splashDamage = this.splashDamage;
    });

    this.setTransient(true);

    this.ammo = new LoadoutAmmo({
      getWorld: () => this.getWorld(),
      loaded: () => this.currentAmmo,
      setLoaded: (rounds) => { this.currentAmmo = rounds; },
      capacity: () => this.ammoCapacity,
      reserveMax: () => this.tuning.reserveMax,
      reloadTime: () => this.reloadTime,
      setReloading: (reloading, completed) => {
        this.isReloading = reloading;
        this.syncNetState();
        if (reloading) {
          this.onReloadStarted.invoke();
          this.soundComponent?.play('reload', 1, true);
          this.startReloadAnimation();
        } else if (completed) {
          this.onReloadCompleted.invoke();
        }
      },
      changed: () => {
        this.syncNetState();
        this.onAmmoChanged.invoke(this.currentAmmo, this.ammoCapacity);
      },
    });
    this.ammo.reserve = tuning.reserveMax;

    // Same mesh as the rifle, so the same grips.
    this.grip = new WeaponGrip({
      node: this,
      mesh: () => this.weaponMesh,
      firstPersonTransform: () => this.modelTransform,
      setRestPose: (position, rotation) => {
        this.originalWeaponPosition.copy(position);
        this.originalWeaponRotation.copy(rotation);
      },
    }, RIFLE_GRIP);
  }

  public override initialize(options?: ENGINE.ProjectileWeaponOptions): void {
    super.initialize(options);
    this.syncNetState();
  }

  /** Grenades fly straight from the muzzle: spread does not apply. */
  public setSpread(_radians: number): void {}

  public useEnemyTuning(): void {
    this.fireInterval = this.tuning.enemyFireIntervalSec;
    this.splashDamage = this.tuning.enemyDamage;
  }

  protected override canReload(): boolean {
    return this.ammo.canReload(this.isReloading);
  }

  protected override startReload(): void {
    if (this.canReload()) this.ammo.startReload();
  }

  protected override consumeAmmo(): void {
    this.isRoundSpent = true;
    super.consumeAmmo();
    this.onAmmoChanged.invoke(this.currentAmmo, this.ammoCapacity);
  }

  protected override doFire(): void {
    this.isRoundSpent = false;
    super.doFire();
    if (this.isRoundSpent) this.onShot.invoke();
  }

  /** Clients: the server's shot reached this copy of the weapon. */
  protected override multicastFireEffects(): void {
    super.multicastFireEffects();
    if (ENGINE.NetRuntime.isClient()) this.onShot.invoke();
  }

  public override endPlay(): boolean {
    if (!super.endPlay()) return false;
    this.ammo.cancelReload();
    this.isReloading = false;
    this.syncNetState();
    return true;
  }

  protected override syncNetState(): void {
    super.syncNetState();
    if (!ENGINE.NetRuntime.isClient()) this.netReserveAmmo = this.ammo.reserve;
  }

  protected override onRepNetAmmo(): void {
    super.onRepNetAmmo();
    this.onAmmoChanged.invoke(this.currentAmmo, this.ammoCapacity);
  }

  protected onRepNetReserveAmmo(): void {
    this.ammo.reserve = this.netReserveAmmo;
    this.onAmmoChanged.invoke(this.currentAmmo, this.ammoCapacity);
  }
}
