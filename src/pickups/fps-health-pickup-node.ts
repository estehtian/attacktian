/**
 * FpsHealthPickupNode - heals the player who walks into it, then comes back after `respawnTime`.
 * The engine's HealthPickupNode does the healing, hiding, respawn, sound and replication;
 * this class keeps enemies and full-health players from using it up, and shows the toast.
 */

import * as ENGINE from '@gnsx/genesys.js';

import { GameSfxUrls } from '../audio/game-audio.js';
import { PICKUPS } from '../const.js';
import { FpsPawn } from '../player/fps-pawn.js';
import { suppressTriggerZoneDebugVisual } from '../game/suppress-trigger-debug-visual.js';

@ENGINE.GameClass()
export class FpsHealthPickupNode extends ENGINE.HealthPickupNode {
  constructor() {
    super();
    this.isRoot = true;
    this.replicated = true;
    this.destroyOnCollect = false;
    this.respawnTime = PICKUPS.respawnSec;
    this.healAmount = PICKUPS.healthAmount;
    this.pickupSoundUrl = GameSfxUrls.pickup;
  }

  public override beginPlay(): boolean {
    if (!super.beginPlay()) return false;
    for (const trigger of this.getNodes(ENGINE.TriggerZoneNode)) suppressTriggerZoneDebugVisual(trigger);
    return true;
  }

  protected override canPickup(actor: ENGINE.SceneNode): boolean {
    return actor instanceof FpsPawn && actor.stats.getCurrentHealth() < actor.stats.getMaxHealth();
  }

  protected override onPickupInternal(collector: ENGINE.SceneNode): void {
    if (!(collector instanceof FpsPawn)) return;
    const before = collector.stats.getCurrentHealth();
    super.onPickupInternal(collector);
    collector.notifyPickupCollected(`+${Math.round(collector.stats.getCurrentHealth() - before)} HP`);
  }
}
