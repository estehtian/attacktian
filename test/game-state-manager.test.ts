/**
 * Single-player screen flow rules (src/mission/game-state-manager.ts): which state may follow
 * which, which states stop the world, and what Escape / P does, including the debounce that keeps
 * the Escape that opened the pause menu from closing it again.
 */
import QUnit from 'qunit';

import { canEnterState, freezesWorld, pauseKeyAction, type GameState } from '../src/mission/game-state-manager.js';
import { PAUSE_KEY_DEBOUNCE_MS } from '../src/player/fps-player-controller.js';

const ALL: GameState[] = ['Loading', 'MainMenu', 'Playing', 'Paused', 'MatchEnd'];

QUnit.module('game flow', () => {
  QUnit.test('the normal run and retry paths are allowed', (assert) => {
    assert.true(canEnterState('Loading', 'MainMenu'));
    assert.true(canEnterState('MainMenu', 'Playing'), 'Play Solo');
    assert.true(canEnterState('Playing', 'Paused'));
    assert.true(canEnterState('Paused', 'Playing'), 'Resume');
    assert.true(canEnterState('Paused', 'MainMenu'), 'Main Menu from pause');
    assert.true(canEnterState('Playing', 'MatchEnd'));
    assert.true(canEnterState('Paused', 'MatchEnd'), 'mission ends while paused');
    assert.true(canEnterState('MatchEnd', 'Playing'), 'Play Again');
    assert.true(canEnterState('MatchEnd', 'MainMenu'));
  });

  QUnit.test('shortcuts that would skip teardown or double-start are refused', (assert) => {
    assert.false(canEnterState('Playing', 'Playing'), 'no second start while playing');
    assert.false(canEnterState('MainMenu', 'Paused'), 'no pause from the menu');
    assert.false(canEnterState('Loading', 'Playing'), 'no play before the menu');
    assert.false(canEnterState('MatchEnd', 'Paused'));
    assert.false(canEnterState('Playing', 'MainMenu'), 'the menu is reached through pause or results');
  });

  QUnit.test('only the pause menu and the result screen stop the world', (assert) => {
    const frozen = ALL.filter((s) => freezesWorld(s));
    assert.deepEqual(frozen, ['Paused', 'MatchEnd']);
  });

  QUnit.test('Escape / P pauses while playing and resumes after the debounce', (assert) => {
    assert.strictEqual(pauseKeyAction('Playing', 0), 'pause');
    assert.strictEqual(pauseKeyAction('Paused', 10), 'none', 'the same Escape does not resume');
    assert.strictEqual(pauseKeyAction('Paused', PAUSE_KEY_DEBOUNCE_MS), 'resume');
    for (const state of ['Loading', 'MainMenu', 'MatchEnd'] as const) {
      assert.strictEqual(pauseKeyAction(state, 10_000), 'none', state);
    }
  });
});
