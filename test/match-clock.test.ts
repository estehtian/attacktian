/**
 * Mission clock (src/mission/match-clock.ts): counts only while running, holds through pauses,
 * and never reports negative time when the clock it is fed goes backwards.
 */
import QUnit from 'qunit';

import { MatchClock } from '../src/mission/match-clock.js';

QUnit.module('MatchClock', () => {
  QUnit.test('counts only while running', (assert) => {
    const clock = new MatchClock();
    assert.strictEqual(clock.elapsedMs(1000), 0, 'not started reads 0');

    clock.start(1000);
    assert.strictEqual(clock.elapsedMs(4000), 3000);

    clock.pause(4000);
    assert.strictEqual(clock.elapsedMs(9000), 3000, 'pause holds the time');

    clock.start(9000);
    assert.strictEqual(clock.elapsedMs(10500), 4500, 'resume continues from the held time');
  });

  QUnit.test('start and pause are idempotent', (assert) => {
    const clock = new MatchClock();
    clock.start(0);
    clock.start(500); // already running: keeps the first start
    assert.strictEqual(clock.elapsedMs(1000), 1000);

    clock.pause(1000);
    clock.pause(5000); // already paused: adds nothing
    assert.strictEqual(clock.elapsedMs(6000), 1000);
  });

  QUnit.test('reset zeroes and stops', (assert) => {
    const clock = new MatchClock();
    clock.start(0);
    clock.reset();
    assert.false(clock.isRunning);
    assert.strictEqual(clock.elapsedMs(5000), 0);
  });

  QUnit.test('a clock that goes backwards never yields negative time', (assert) => {
    const clock = new MatchClock();
    clock.start(1000);
    assert.strictEqual(clock.elapsedMs(500), 0);
    clock.pause(500);
    assert.strictEqual(clock.elapsedMs(2000), 0);
  });
});
