/**
 * FpsMovementNode's pure rules (src/player/fps-movement-node.ts): sprint / crouch round-trip
 * through the move flags, sprint wins over crouch, no stance moves at walk speed, and jump
 * height in metres ↔ take-off speed under the default character gravity.
 */
import QUnit from 'qunit';

import {
  CHARACTER_GRAVITY,
  CROUCH_FLAG,
  SPRINT_FLAG,
  decodeStanceFlags,
  encodeStanceFlags,
  jumpHeightForSpeed,
  jumpSpeedForHeight,
  stanceSpeedScale,
} from '../src/player/fps-movement-node.js';

QUnit.module('stance speed', () => {
  QUnit.test('flags round-trip', (assert) => {
    for (const isSprinting of [false, true]) {
      for (const isCrouching of [false, true]) {
        assert.deepEqual(decodeStanceFlags(encodeStanceFlags(isSprinting, isCrouching)), { isSprinting, isCrouching });
      }
    }
    assert.equal(encodeStanceFlags(false, false), 0);
  });

  QUnit.test('speed scale per stance', (assert) => {
    assert.equal(stanceSpeedScale(0, 1.75, 0.5), 1);
    assert.equal(stanceSpeedScale(SPRINT_FLAG, 1.75, 0.5), 1.75);
    assert.equal(stanceSpeedScale(CROUCH_FLAG, 1.75, 0.5), 0.5);
    assert.equal(stanceSpeedScale(SPRINT_FLAG | CROUCH_FLAG, 1.75, 0.5), 1.75, 'sprint wins');
  });
});

/** `actual` within `tolerance` of `expected`. */
function near(assert: Assert, actual: number, expected: number, tolerance: number, message?: string): void {
  assert.true(Math.abs(actual - expected) <= tolerance, `${message ?? ''} ${actual} ≈ ${expected}`.trim());
}

QUnit.module('jump', () => {
  QUnit.test('matches the engine table (√(98.1 × apex))', (assert) => {
    near(assert, CHARACTER_GRAVITY, 49.05, 1e-9);
    near(assert, jumpSpeedForHeight(1), 9.9, 0.01);
    near(assert, jumpSpeedForHeight(1.5), 12.13, 0.01);
    near(assert, jumpHeightForSpeed(12), 1.468, 0.001, 'engine default speed');
  });

  QUnit.test('the template default keeps the original take-off speed of 20', (assert) => {
    near(assert, jumpSpeedForHeight(4.08), 20, 0.01);
  });

  QUnit.test('height and speed convert back and forth', (assert) => {
    for (const h of [0.5, 1.2, 2, 3.7]) {
      near(assert, jumpHeightForSpeed(jumpSpeedForHeight(h)), h, 1e-9);
    }
  });

  QUnit.test('no jump for non-positive or invalid input', (assert) => {
    assert.strictEqual(jumpSpeedForHeight(0), 0);
    assert.strictEqual(jumpSpeedForHeight(-1), 0);
    assert.strictEqual(jumpSpeedForHeight(Number.NaN), 0);
    assert.strictEqual(jumpSpeedForHeight(1, 0), 0, 'no gravity');
    assert.strictEqual(jumpHeightForSpeed(-5), 0);
  });
});
