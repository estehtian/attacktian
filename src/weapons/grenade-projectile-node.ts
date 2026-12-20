/**
 * GrenadeProjectileNode - an arcing grenade that bursts on impact or when its fuse runs out,
 * dealing splash damage. Tuning comes from `GRENADE_LAUNCHER` in `const.ts`.
 *
 * The blast is the engine's area damage, falling to none at the edge; walls do not block it.
 * Online, only the server's grenade deals damage; each client's copy is cosmetic and only
 * plays the burst. A grenade removed for any other reason (Retry, leaving the match) is
 * removed silently.
 */

import * as ENGINE from '@gnsx/genesys.js';
import type * as THREE from 'three';

import { GameSfxUrls, playSfx } from '../audio/game-audio.js';
import { GRENADE_LAUNCHER } from '../const.js';

@ENGINE.GameClass()
export class GrenadeProjectileNode extends ENGINE.Projectile {
  /** Damage at the centre of the blast; the launcher sets it per shot. */
  public splashDamage: number = GRENADE_LAUNCHER.splashDamage;
  private fuseLeftSec: number = GRENADE_LAUNCHER.fuseSec;
  private hasExploded: boolean = false;

  public override tickPrePhysics(deltaTime: number): void {
    super.tickPrePhysics(deltaTime);
    if (this.hasExploded) return;
    this.fuseLeftSec -= deltaTime;
    if (this.fuseLeftSec <= 0) {
      this.explode(this.getWorldPosition());
      this.destroy();
    }
  }

  protected override onHit(
    _node: ENGINE.SceneNode,
    otherNode: ENGINE.SceneNode,
    event: ENGINE.CollisionEvent,
  ): void {
    const otherRoot = otherNode.getRoot();
    if (otherRoot === this || otherRoot === this.getOwner()) return;

    this.explode(event.otherPoint?.clone() ?? this.getWorldPosition());
    this.destroy();
  }

  private explode(origin: THREE.Vector3): void {
    if (this.hasExploded) return;
    this.hasExploded = true;

    const world = this.getWorld();
    if (!world) return;

    if (ENGINE.NetRuntime.isServer() && this.splashDamage > 0) {
      const owner = this.getOwner();
      ENGINE.applyAreaDamage(world, {
        center: origin,
        radius: GRENADE_LAUNCHER.splashRadius,
        amount: this.splashDamage,
        edgeScale: 0,
        ignore: owner ? [owner, this] : [this],
        instigator: owner ?? undefined,
      });
    }

    if (ENGINE.NetRuntime.isHeadless()) return;
    playSfx(world, GameSfxUrls.grenadeExplode, 0.85);
    void world.globalParticleManager.spawnVFXFromPath(
      '@project/assets/vfx/explosion-burst.vfx.json',
      { position: origin.clone() },
    );
  }
}
