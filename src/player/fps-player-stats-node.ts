/**
 * FpsPlayerStatsNode - health for players and enemies. The pawn survives death (the game mode
 * respawns players; a dead enemy hides), there is no passive regen (pickups heal), and the
 * debug god mode blocks damage.
 */

import * as ENGINE from '@gnsx/genesys.js';

@ENGINE.GameClass()
export class FpsPlayerStatsNode extends ENGINE.CharacterStatsNode {
  /** Fires when debug god mode is toggled. Arg: enabled. */
  public readonly onGodModeChanged = new ENGINE.Delegate<[boolean], void>();

  private godMode: boolean = false;

  constructor() {
    super();
    this.deathPolicy = ENGINE.DeathPolicy.Keep;
    this.healthRegen = 0;
  }

  /** The pawn's stats node. A prefab saves it as a child; a code-built pawn gets a new one. */
  public static ensureOn(pawn: ENGINE.SceneNode, maxHealth: number): FpsPlayerStatsNode {
    let stats = pawn.getNode(FpsPlayerStatsNode);
    if (!stats) {
      stats = FpsPlayerStatsNode.create({ name: 'Stats', maxHealth });
      pawn.add(stats);
    }
    stats.setMaxHealth(maxHealth);
    return stats;
  }

  public isGodMode(): boolean {
    return this.godMode;
  }

  /** Debug invulnerability. Turning it on also restores full health. */
  public setGodMode(enabled: boolean): void {
    if (this.godMode === enabled) return;
    this.godMode = enabled;
    if (enabled) this.revive(this.getMaxHealth());
    this.onGodModeChanged.invoke(enabled);
  }

  public override takeDamage(event: ENGINE.DamageEvent): number {
    return this.godMode ? 0 : super.takeDamage(event);
  }
}
