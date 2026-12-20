/**
 * Mission objective (src/mission/objective-tracker.ts): the pure rules (spawn → defeat every enemy
 * → exit opens → reach it; no-enemy runs, late deaths, a locked exit, bad counts, goal text and
 * replicated phase parsing), then ObjectiveTracker with stand-in exit and session info: the exit
 * opens on the last kill, a player already standing in it completes the mission at once without a
 * stale state being published afterwards, and reset re-announces the first goal.
 */
import QUnit from 'qunit';

import type { ExitTriggerNode } from '../src/mission/exit-trigger-node.js';
import type { FpsMissionSessionInfo } from '../src/mission/fps-mission-session-info.js';
import {
  INITIAL_OBJECTIVE,
  ObjectiveState,
  ObjectiveTracker,
  objectiveAfterEnemyDeath,
  objectiveAfterExitReached,
  objectiveAfterSpawn,
  objectiveGoalText,
  parseObjectiveState,
} from '../src/mission/objective-tracker.js';

QUnit.module('objective rules', () => {
  QUnit.test('a run with enemies starts locked', (assert) => {
    const s = objectiveAfterSpawn(3);
    assert.deepEqual(s, { state: ObjectiveState.EnemyAlive, aliveEnemies: 3, enemiesDefeated: 0 });
    assert.strictEqual(objectiveGoalText(s), 'Defeat the enemy! (3 remaining)');
  });

  QUnit.test('a run with no enemies opens the exit at once (no soft lock)', (assert) => {
    const s = objectiveAfterSpawn(0);
    assert.strictEqual(s.state, ObjectiveState.ExitUnlocked);
    assert.strictEqual(objectiveGoalText(s), 'Reach the exit!');
  });

  QUnit.test('the last death unlocks the exit', (assert) => {
    let s = objectiveAfterSpawn(2);
    s = objectiveAfterEnemyDeath(s);
    assert.strictEqual(s.state, ObjectiveState.EnemyAlive);
    assert.strictEqual(objectiveGoalText(s), 'Defeat the enemy!', 'one left reads without a count');
    s = objectiveAfterEnemyDeath(s);
    assert.deepEqual(s, { state: ObjectiveState.ExitUnlocked, aliveEnemies: 0, enemiesDefeated: 2 });
  });

  QUnit.test('late or duplicate deaths after unlock change nothing', (assert) => {
    const unlocked = objectiveAfterEnemyDeath(objectiveAfterSpawn(1));
    assert.strictEqual(objectiveAfterEnemyDeath(unlocked), unlocked);
  });

  QUnit.test('the exit completes the mission only while open', (assert) => {
    const locked = objectiveAfterSpawn(1);
    assert.strictEqual(objectiveAfterExitReached(locked), locked, 'locked exit does nothing');

    const unlocked = objectiveAfterEnemyDeath(locked);
    const done = objectiveAfterExitReached(unlocked);
    assert.strictEqual(done.state, ObjectiveState.LevelComplete);
    assert.strictEqual(done.enemiesDefeated, 1);
    assert.strictEqual(objectiveAfterExitReached(done), done, 'reaching it again changes nothing');
  });

  QUnit.test('bad spawn counts are clamped', (assert) => {
    assert.strictEqual(objectiveAfterSpawn(-4).aliveEnemies, 0);
    assert.strictEqual(objectiveAfterSpawn(2.7).aliveEnemies, 2);
  });

  QUnit.test('the initial state reads as the first goal', (assert) => {
    assert.strictEqual(INITIAL_OBJECTIVE.state, ObjectiveState.EnemyAlive);
    assert.strictEqual(objectiveGoalText(INITIAL_OBJECTIVE), 'Defeat the enemy!');
  });

  QUnit.test('a replicated phase string parses safely', (assert) => {
    assert.strictEqual(parseObjectiveState('ExitUnlocked'), ObjectiveState.ExitUnlocked);
    assert.strictEqual(parseObjectiveState('LevelComplete'), ObjectiveState.LevelComplete);
    assert.strictEqual(parseObjectiveState('<b>bogus</b>'), ObjectiveState.EnemyAlive);
    assert.strictEqual(parseObjectiveState(''), ObjectiveState.EnemyAlive);
  });
});

/** Exit stand-in: opening it can report a player already standing in the zone, like ExitTriggerNode does. */
function fakeExit(tracker: ObjectiveTracker, playerInZone: boolean): ExitTriggerNode {
  const exit = {
    enabled: false,
    reset(): void {
      exit.enabled = false;
    },
    setEnabled(on: boolean): void {
      exit.enabled = on;
      if (on && playerInZone) tracker.handlePlayerReachedExit();
    },
  };
  return exit as unknown as ExitTriggerNode;
}

/** Session-info stand-in that records every published state. */
function fakeSession(published: string[]): FpsMissionSessionInfo {
  return {
    publishObjective: (s: { state: string }) => published.push(s.state),
  } as unknown as FpsMissionSessionInfo;
}

QUnit.module('ObjectiveTracker', () => {
  QUnit.test('last kill with a player already in the exit ends complete', (assert) => {
    const tracker = new ObjectiveTracker();
    tracker.setExitTrigger(fakeExit(tracker, true));
    const published: string[] = [];
    tracker.setSessionInfo(fakeSession(published));
    const goals: string[] = [];
    tracker.onGoalTextChanged.add((text) => goals.push(text));
    let completions = 0;
    tracker.onLevelComplete.add(() => completions++);

    tracker.setAliveEnemyCount(1);
    goals.length = 0;
    tracker.handleEnemyDied();

    assert.strictEqual(tracker.state, ObjectiveState.LevelComplete);
    assert.strictEqual(completions, 1);
    assert.strictEqual(published[published.length - 1], ObjectiveState.LevelComplete, 'session ends complete');
    assert.deepEqual(goals, ['Reach the exit!'], 'no goal text after completion');
  });

  QUnit.test('exit opens on the last kill and completes on reach', (assert) => {
    const tracker = new ObjectiveTracker();
    const exit = fakeExit(tracker, false) as unknown as { enabled: boolean };
    tracker.setExitTrigger(exit as unknown as ExitTriggerNode);
    tracker.setAliveEnemyCount(2);
    tracker.handleEnemyDied();
    assert.false(exit.enabled);
    tracker.handleEnemyDied();
    assert.true(exit.enabled);
    tracker.handlePlayerReachedExit();
    assert.strictEqual(tracker.state, ObjectiveState.LevelComplete);
  });

  QUnit.test('reset re-announces the first goal and locks the exit', (assert) => {
    const tracker = new ObjectiveTracker();
    const exit = fakeExit(tracker, false) as unknown as { enabled: boolean };
    tracker.setExitTrigger(exit as unknown as ExitTriggerNode);
    tracker.setAliveEnemyCount(0);
    assert.true(exit.enabled);
    const goals: string[] = [];
    tracker.onGoalTextChanged.add((text) => goals.push(text));
    tracker.reset();
    tracker.reset();
    assert.false(exit.enabled);
    assert.deepEqual(goals, ['Defeat the enemy!', 'Defeat the enemy!']);
  });
});
