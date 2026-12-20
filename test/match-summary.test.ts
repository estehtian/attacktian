/**
 * Mission result summary (src/game/match-summary.ts): time formatting past an hour and for bad
 * input, and the time / kills / deaths lines with counts clamped to whole non-negative numbers.
 */
import QUnit from 'qunit';

import { buildMissionSummary, formatDuration } from '../src/game/match-summary.js';

QUnit.module('formatDuration', () => {
  QUnit.test('minutes and seconds', (assert) => {
    assert.strictEqual(formatDuration(0), '0:00');
    assert.strictEqual(formatDuration(999), '0:00', 'rounds down to whole seconds');
    assert.strictEqual(formatDuration(65_000), '1:05');
    assert.strictEqual(formatDuration(59 * 60_000 + 59_000), '59:59');
  });

  QUnit.test('hours past sixty minutes', (assert) => {
    assert.strictEqual(formatDuration(3_600_000), '1:00:00');
    assert.strictEqual(formatDuration(3_600_000 + 5 * 60_000 + 7_000), '1:05:07');
  });

  QUnit.test('bad input reads as zero', (assert) => {
    assert.strictEqual(formatDuration(-5000), '0:00');
    assert.strictEqual(formatDuration(Number.NaN), '0:00');
    assert.strictEqual(formatDuration(Number.POSITIVE_INFINITY), '0:00');
  });
});

QUnit.module('buildMissionSummary', () => {
  QUnit.test('lists time, kills and deaths in order', (assert) => {
    const summary = buildMissionSummary({ elapsedMs: 154_000, kills: 3, deaths: 1 });
    assert.strictEqual(summary.title, 'Level Complete');
    assert.deepEqual(summary.stats, [
      { label: 'Time', value: '2:34' },
      { label: 'Kills', value: '3' },
      { label: 'Deaths', value: '1' },
    ]);
  });

  QUnit.test('clamps counts to whole non-negative numbers', (assert) => {
    const summary = buildMissionSummary({ elapsedMs: 0, kills: -2, deaths: 1.7 });
    assert.strictEqual(summary.stats[1]?.value, '0');
    assert.strictEqual(summary.stats[2]?.value, '1');
  });
});
