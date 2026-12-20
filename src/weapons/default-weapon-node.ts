/**
 * DefaultWeaponNode - the hitscan rifle, with a magazine and a capped reserve.
 *
 * Tuning comes from `RIFLE` in `const.ts`. The shotgun subclasses it with its own tuning and
 * grip. The reserve and reload live in {@link LoadoutAmmo}, the hand poses in {@link WeaponGrip}.
 */

import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { RIFLE, type WeaponTuning } from '../const.js';
import type { FpsWeapon } from './fps-weapon.js';
import { LoadoutAmmo } from './weapon-ammo.js';
import { RIFLE_GRIP, WeaponGrip, type WeaponGripConfig } from './weapon-grip.js';

@ENGINE.GameClass()
export class DefaultWeaponNode extends ENGINE.InstantHitWeaponNode implements FpsWeapon {
  public readonly displayName: string = 'RIFLE';

  public readonly onShot = new ENGINE.Delegate<[], void>();
  public readonly onAmmoChanged = new ENGINE.Delegate<[number, number], void>();

  public readonly ammo: LoadoutAmmo;
  public readonly grip: WeaponGrip;

  /** The server's reserve, sent to the owning client for the HUD. Written by `syncNetState`. */
  @ENGINE.property({ replicate: true, transient: true, hidden: true, net: { netType: 'uint', replicateTo: 'owner' } })
  protected netReserveAmmo: number = 0;

  /** Set by `consumeAmmo`, so `doFire` only reports shots that really left the barrel. */
  private isRoundSpent: boolean = false;

  /** This weapon's numbers. A subclass returns its own entry from `const.ts`. */
  public get tuning(): WeaponTuning {
    return RIFLE;
  }

  constructor() {
    super();
    const { tuning } = this;

    this.fireInterval = tuning.fireInterval;
    this.isSingleFire = false;
    this.damage = tuning.damage;
    this.range = tuning.range;
    this.ammoCapacity = tuning.magazine;
    this.reloadTime = tuning.reloadTime;
    this.spread = THREE.MathUtils.degToRad(tuning.hipSpreadDeg);

    this.modelPath = '@project/assets/models/SM_Rifle.glb';
    this.modelTransform = {
      position: new THREE.Vector3(0.1, -0.1, -0.25),
      rotation: new THREE.Euler(0, THREE.MathUtils.degToRad(-90), 0),
    };
    this.fireSoundUrl = '@engine/assets/sounds/game-gun-short.mp3';
    this.recoilOptions = {
      weaponRecoilDistance: 0.05,
      weaponRecoilDuration: 0.05,
      weaponRecoilRotation: 0,
    };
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

    this.grip = new WeaponGrip({
      node: this,
      mesh: () => this.weaponMesh,
      firstPersonTransform: () => this.modelTransform,
      setRestPose: (position, rotation) => {
        this.originalWeaponPosition.copy(position);
        this.originalWeaponRotation.copy(rotation);
      },
    }, this.gripConfig());
  }

  /** Hand poses for this weapon's mesh. A subclass with another mesh returns its own. Read once, in the constructor. */
  protected gripConfig(): WeaponGripConfig {
    return RIFLE_GRIP;
  }

  public override initialize(options?: ENGINE.InstantHitWeaponOptions): void {
    super.initialize(options);
    this.syncNetState();
  }

  public setSpread(radians: number): void {
    this.spread = radians;
  }

  public useEnemyTuning(): void {
    this.damage = this.tuning.enemyDamage;
    this.fireInterval = this.tuning.enemyFireIntervalSec;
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
    // The auto-fire loop calls doFire on an empty magazine too; report only real shots.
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

  /** Also sends the reserve, which only the server spends and refills, to the owning client. */
  protected override syncNetState(): void {
    super.syncNetState();
    if (!ENGINE.NetRuntime.isClient()) this.netReserveAmmo = this.ammo.reserve;
  }

  /** Owning client: the server's magazine count arrived. */
  protected override onRepNetAmmo(): void {
    super.onRepNetAmmo();
    this.onAmmoChanged.invoke(this.currentAmmo, this.ammoCapacity);
  }

  /** Owning client: the server's reserve arrived. */
  protected onRepNetReserveAmmo(): void {
    this.ammo.reserve = this.netReserveAmmo;
    this.onAmmoChanged.invoke(this.currentAmmo, this.ammoCapacity);
  }

  protected override playHitEffect(hitInfo: ENGINE.HitInfo): void {
    if (ENGINE.NetRuntime.isHeadless()) return;
    super.playHitEffect(hitInfo);
  }
}
