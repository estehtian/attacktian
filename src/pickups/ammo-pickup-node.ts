/**
 * AmmoPickupNode - gives the active weapon rounds (into the reserve, or into the magazine when
 * the reserve is full), then comes back after `respawnTime`. The engine's PickupNode does
 * the hiding, respawn, sound and replication; ammo reaches the owning client through the
 * weapon's replicated counts.
 */

import * as ENGINE from '@gnsx/genesys.js';

import { GameSfxUrls } from '../audio/game-audio.js';
import { pickupGrant } from '../weapons/weapon-ammo.js';
import { PICKUPS } from '../const.js';
import { FpsPawn } from '../player/fps-pawn.js';
import { suppressTriggerZoneDebugVisual } from '../game/suppress-trigger-debug-visual.js';

@ENGINE.GameClass()
export class AmmoPickupNode extends ENGINE.PickupNode {
  constructor() {
    super();
    this.isRoot = true;
    this.replicated = true;
    this.destroyOnCollect = false;
    this.respawnTime = PICKUPS.respawnSec;
    this.pickupSoundUrl = GameSfxUrls.pickup;
  }

  public override beginPlay(): boolean {
    if (!super.beginPlay()) return false;
    for (const trigger of this.getNodes(ENGINE.TriggerZoneNode)) suppressTriggerZoneDebugVisual(trigger);
    return true;
  }

  /** A player whose active weapon has room for more rounds. */
  protected override canPickup(actor: ENGINE.SceneNode): boolean {
    if (!(actor instanceof FpsPawn)) return false;
    const { ammo } = actor.weapon;
    return !ammo.isReserveFull() || !ammo.isMagazineFull();
  }

  protected override onPickupInternal(collector: ENGINE.SceneNode): void {
    if (!(collector instanceof FpsPawn)) return;
    const { weapon } = collector;
    const grant = pickupGrant(PICKUPS.ammoAmount, {
      loaded: weapon.getCurrentAmmo(),
      capacity: weapon.getMaxAmmo(),
      reserve: weapon.ammo.reserve,
      reserveMax: weapon.tuning.reserveMax,
    });
    const given = weapon.ammo.addReserve(grant.toReserve) + weapon.ammo.addMagazine(grant.toMagazine);
    super.onPickupInternal(collector);
    collector.notifyPickupCollected(`+${given} Ammo`);
  }
}
