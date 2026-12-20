/**
 * ObjectiveTracker — match objective FSM (defeat enemies → unlock exit → complete).
 *
 * Runs where the mission runs: single player, or the server in a co-op build. The pure rules
 * are at the end of this file. Each change goes to the goal-text listeners, to the exit
 * trigger and, when one is set, to a replicated FpsMissionSessionInfo so connected
 * clients can show the same objective (see {@link setSessionInfo}).
 */

import * as ENGINE from '@gnsx/genesys.js';

import type { FpsMissionSessionInfo } from './fps-mission-session-info.js';
import type { ExitTriggerNode } from './exit-trigger-node.js';

export class ObjectiveTracker {
  public readonly onGoalTextChanged = new ENGINE.Delegate<[string], void>();
  public readonly onLevelComplete = new ENGINE.Delegate<[], void>();

  private currentSnapshot: ObjectiveSnapshot = INITIAL_OBJECTIVE;
  private exitTriggerNode: ExitTriggerNode | null = null;
  private sessionInfo: FpsMissionSessionInfo | null = null;

  public setExitTrigger(trigger: ExitTriggerNode | null): void {
    this.exitTriggerNode = trigger;
  }

  public get exitTrigger(): ExitTriggerNode | null {
    return this.exitTriggerNode;
  }

  /**
   * Server: also publish every change to this replicated session info (null to stop).
   * Clients read it there; they never run their own tracker.
   */
  public setSessionInfo(info: FpsMissionSessionInfo | null): void {
    this.sessionInfo = info;
    info?.publishObjective(this.currentSnapshot);
  }

  public get state(): ObjectiveState {
    return this.currentSnapshot.state;
  }

  /** Reset objective counters and lock the exit (does not spawn enemies). */
  public reset(): void {
    this.exitTriggerNode?.reset();
    this.apply(INITIAL_OBJECTIVE);
  }

  /** Call after enemies have been spawned for a new round. */
  public setAliveEnemyCount(count: number): void {
    this.apply(objectiveAfterSpawn(count));
  }

  public handleEnemyDied(): void {
    this.apply(objectiveAfterEnemyDeath(this.currentSnapshot));
  }

  public handlePlayerReachedExit(): void {
    this.apply(objectiveAfterExitReached(this.currentSnapshot));
  }

  private apply(next: ObjectiveSnapshot): void {
    const previous = this.currentSnapshot;
    // reset() always re-announces the goal, even when nothing changed.
    if (next === previous && next !== INITIAL_OBJECTIVE) return;
    this.currentSnapshot = next;
    this.sessionInfo?.publishObjective(next);

    if (next.state === ObjectiveState.LevelComplete) {
      if (previous.state !== ObjectiveState.LevelComplete) this.onLevelComplete.invoke();
      return;
    }
    this.onGoalTextChanged.invoke(objectiveGoalText(next));

    // Last: opening the exit completes the mission at once when a player already stands in
    // it, which re-enters _apply. Nothing of this call may run after that.
    if (next.state === ObjectiveState.ExitUnlocked && previous.state !== ObjectiveState.ExitUnlocked) {
      this.exitTriggerNode?.setEnabled(true);
    }
  }
}

// ── Objective rules (pure, tested) ────────────────────────────────────────────────────────

/** Objective phases, in order. */
export const ObjectiveState = {
  EnemyAlive: 'EnemyAlive',
  ExitUnlocked: 'ExitUnlocked',
  LevelComplete: 'LevelComplete',
} as const;
export type ObjectiveState = typeof ObjectiveState[keyof typeof ObjectiveState];

/** Everything a client needs to show the objective. */
export interface ObjectiveSnapshot {
  readonly state: ObjectiveState;
  readonly aliveEnemies: number;
  readonly enemiesDefeated: number;
}

export const INITIAL_OBJECTIVE: ObjectiveSnapshot = {
  state: ObjectiveState.EnemyAlive,
  aliveEnemies: 0,
  enemiesDefeated: 0,
};

/** Read a phase that arrived as a plain string; anything unknown reads as the first phase. */
export function parseObjectiveState(value: string): ObjectiveState {
  return value === ObjectiveState.ExitUnlocked || value === ObjectiveState.LevelComplete
    ? value
    : ObjectiveState.EnemyAlive;
}

/** A new run spawned `count` enemies. With none, the exit opens at once (no soft lock). */
export function objectiveAfterSpawn(count: number): ObjectiveSnapshot {
  const alive = Math.max(0, Math.floor(count));
  return {
    state: alive > 0 ? ObjectiveState.EnemyAlive : ObjectiveState.ExitUnlocked,
    aliveEnemies: alive,
    enemiesDefeated: 0,
  };
}

/** One enemy died. Late or duplicate deaths after the exit opened change nothing. */
export function objectiveAfterEnemyDeath(current: ObjectiveSnapshot): ObjectiveSnapshot {
  if (current.state !== ObjectiveState.EnemyAlive) return current;
  const alive = Math.max(0, current.aliveEnemies - 1);
  return {
    state: alive > 0 ? ObjectiveState.EnemyAlive : ObjectiveState.ExitUnlocked,
    aliveEnemies: alive,
    enemiesDefeated: current.enemiesDefeated + 1,
  };
}

/** A player reached the exit. Completes the mission only while the exit is open. */
export function objectiveAfterExitReached(current: ObjectiveSnapshot): ObjectiveSnapshot {
  if (current.state !== ObjectiveState.ExitUnlocked) return current;
  return { ...current, state: ObjectiveState.LevelComplete };
}

/** The goal line the HUD shows for a snapshot. */
export function objectiveGoalText(snapshot: ObjectiveSnapshot): string {
  if (snapshot.state !== ObjectiveState.EnemyAlive) return 'Reach the exit!';
  return snapshot.aliveEnemies > 1
    ? `Defeat the enemy! (${snapshot.aliveEnemies} remaining)`
    : 'Defeat the enemy!';
}
