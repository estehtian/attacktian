/**
 * Settings storage (src/game/game-settings.ts): parsing a stored value into a clamped
 * number with a fallback, and the behaviour when storage is missing or throws (blocked
 * storage must give defaults and never stop the game).
 */
import QUnit from 'qunit';

import {
  DEFAULT_EFFECTS_VOLUME,
  DEFAULT_MOUSE_SENSITIVITY,
  DEFAULT_MUSIC_VOLUME,
  getSavedEffectsVolume,
  getSavedMusicVolume,
  getSavedSensitivity,
  parseSetting,
  SENSITIVITY_MAX,
  setSavedEffectsVolume,
  setSavedSensitivity,
} from '../src/game/game-settings.js';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;
const globals = globalThis as { localStorage?: StorageLike };

/** Run `body` with `storage` as globalThis.localStorage, then restore what was there. */
function withStorage(storage: StorageLike | undefined, body: () => void): void {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });
  try {
    body();
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globals.localStorage;
  }
}

function memoryStorage(): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
  };
}

const throwing: StorageLike = {
  getItem: () => {
    throw new Error('SecurityError: storage blocked');
  },
  setItem: () => {
    throw new Error('QuotaExceededError');
  },
};

QUnit.module('game settings', () => {
  QUnit.test('parseSetting clamps and falls back', (assert) => {
    assert.strictEqual(parseSetting(null, 0.5, 0, 1), 0.5, 'missing');
    assert.strictEqual(parseSetting('', 0.5, 0, 1), 0.5, 'empty');
    assert.strictEqual(parseSetting('abc', 0.5, 0, 1), 0.5, 'not a number');
    assert.strictEqual(parseSetting('Infinity', 0.5, 0, 1), 0.5, 'not finite');
    assert.strictEqual(parseSetting('0.25', 0.5, 0, 1), 0.25);
    assert.strictEqual(parseSetting('7', 0.5, 0, 1), 1, 'clamped high');
    assert.strictEqual(parseSetting('-3', 0.5, 0, 1), 0, 'clamped low');
  });

  QUnit.test('blocked storage gives defaults and writes do not throw', (assert) => {
    withStorage(throwing, () => {
      assert.strictEqual(getSavedSensitivity(), DEFAULT_MOUSE_SENSITIVITY);
      assert.strictEqual(getSavedMusicVolume(), DEFAULT_MUSIC_VOLUME);
      assert.strictEqual(getSavedEffectsVolume(), DEFAULT_EFFECTS_VOLUME);
      setSavedSensitivity(0.3);
      setSavedEffectsVolume(0.2);
      assert.true(true, 'writes were skipped without throwing');
    });
  });

  QUnit.test('no storage at all gives defaults', (assert) => {
    withStorage(undefined, () => {
      assert.strictEqual(getSavedSensitivity(), DEFAULT_MOUSE_SENSITIVITY);
      setSavedSensitivity(0.3);
      assert.strictEqual(getSavedSensitivity(), DEFAULT_MOUSE_SENSITIVITY);
    });
  });

  QUnit.test('values round-trip and are clamped on read', (assert) => {
    withStorage(memoryStorage(), () => {
      setSavedSensitivity(0.3);
      assert.strictEqual(getSavedSensitivity(), 0.3);
      setSavedSensitivity(9);
      assert.strictEqual(getSavedSensitivity(), SENSITIVITY_MAX);
    });
  });
});
