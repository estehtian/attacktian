/**
 * FpsMissionSessionInfo — the mission objective every client reads (phase, enemies
 * left, enemies defeated). Written only where the mission runs (single player, or the
 * server in a co-op build) through ObjectiveTracker.setSessionInfo.
 *
 * Single player does not need it to play: FpsObjectiveGameMode drives its HUD from the
 * tracker directly. It is the hook for co-op on default.genesys-scene: a client-side
 * HUD reads {@link snapshot} and {@link goalText}, or reacts in {@link onObjectiveChanged}.
 */

import * as ENGINE from '@gnsx/genesys.js';

import {
  objectiveGoalText,
  parseObjectiveState,
  type ObjectiveSnapshot,
} from './objective-tracker.js';

@ENGINE.GameClass()
export class FpsMissionSessionInfo extends ENGINE.GameSessionInfo {
  /** Fires on clients when a replicated objective update arrives, and on the server on publish. */
  public readonly onObjectiveChanged = new ENGINE.Delegate<[ObjectiveSnapshot], void>();

  /** ObjectiveState as a plain string on the wire; read it through {@link snapshot}. */
  @ENGINE.property({ type: 'string', replicate: true, transient: true, hidden: true, net: { netType: 'string' } })
  public objectiveState: string = 'EnemyAlive';

  @ENGINE.property({ type: 'number', replicate: true, transient: true, hidden: true, net: { netType: 'uint' } })
  public aliveEnemies: number = 0;

  @ENGINE.property({ type: 'number', replicate: true, transient: true, hidden: true, net: { netType: 'uint' } })
  public enemiesDefeated: number = 0;

  public get snapshot(): ObjectiveSnapshot {
    return {
      state: parseObjectiveState(this.objectiveState),
      aliveEnemies: this.aliveEnemies,
      enemiesDefeated: this.enemiesDefeated,
    };
  }

  public get goalText(): string {
    return objectiveGoalText(this.snapshot);
  }

  /** Server: write the tracker's latest state. */
  public publishObjective(snapshot: ObjectiveSnapshot): void {
    if (!ENGINE.NetRuntime.isServer()) return;
    this.objectiveState = snapshot.state;
    this.aliveEnemies = snapshot.aliveEnemies;
    this.enemiesDefeated = snapshot.enemiesDefeated;
    this.onObjectiveChanged.invoke(this.snapshot);
  }

  public onRepObjectiveState(): void {
    this.onObjectiveChanged.invoke(this.snapshot);
  }

  public onRepAliveEnemies(): void {
    this.onObjectiveChanged.invoke(this.snapshot);
  }

  public onRepEnemiesDefeated(): void {
    this.onObjectiveChanged.invoke(this.snapshot);
  }
}
