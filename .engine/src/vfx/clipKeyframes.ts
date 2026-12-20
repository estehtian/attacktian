/**
 * Utility module for VFX clip-time keyframe tracks (number and tint keys): normalizing, sampling and integrating them
 * on the CPU at emit time, and each frame for light. Distinct from particle-lifetime curves (fade, colour ramp).
 *
 * @gotcha `sampleClipNumber`, `integrateClipNumber` and `sampleClipTint` need keys already sorted by time: run raw
 * keys through `normalizeClipNumberKeys` or `normalizeClipTintKeys` first.
 * @gotcha Before its first key a number track returns the fallback (default 1), not the first key's value; a tint
 * track returns null.
 * @gotcha Normalizing drops keys with a negative or non-finite time, and keeps the last value of keys that share a
 * time.
 *
 * @module
 */

import * as THREE from 'three';

import { VFXClipNumberKey, VFXClipTintKey } from './types.js';

import type { VFXEmitterSettings } from './types.js';

const tmpColorA = new THREE.Color();
const tmpColorB = new THREE.Color();

/** @internal @derived */
export const CLIP_NUMBER_CHANNELS = ['clipRate', 'clipSize', 'clipSpeed', 'clipLight'] as const;

/** @public */
export function normalizeClipNumberKeys(
  keys: Array<Pick<VFXClipNumberKey, 't' | 'value'>> | undefined
): VFXClipNumberKey[] {
  if (!keys || keys.length === 0) {
    return [];
  }
  const byTime = new Map<number, number>();
  for (const key of keys) {
    if (
      typeof key.t === 'number' && Number.isFinite(key.t) && key.t >= 0
      && typeof key.value === 'number' && Number.isFinite(key.value)
    ) {
      byTime.set(key.t, key.value);
    }
  }
  return [...byTime.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([t, value]) => {
      const next = new VFXClipNumberKey();
      next.t = t;
      next.value = value;
      return next;
    });
}

/** @public */
export function normalizeClipTintKeys(
  keys: Array<Pick<VFXClipTintKey, 't' | 'color'>> | undefined
): VFXClipTintKey[] {
  if (!keys || keys.length === 0) {
    return [];
  }
  const byTime = new Map<number, string>();
  for (const key of keys) {
    if (
      typeof key.t === 'number' && Number.isFinite(key.t) && key.t >= 0
      && typeof key.color === 'string' && key.color.length > 0
    ) {
      byTime.set(key.t, key.color);
    }
  }
  return [...byTime.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([t, color]) => {
      const next = new VFXClipTintKey();
      next.t = t;
      next.color = color;
      return next;
    });
}

/**
 * Fallback until the first key, lerp between keys, hold last. Empty track returns `fallback`.
 *
 * @public
 */
export function sampleClipNumber(
  keys: VFXClipNumberKey[],
  time: number,
  fallback: number = 1
): number {
  if (keys.length === 0) {
    return fallback;
  }
  if (time < keys[0].t) {
    return fallback;
  }
  if (keys.length === 1) {
    return keys[0].value;
  }
  for (let i = 1; i < keys.length; i++) {
    if (time <= keys[i].t) {
      const t0 = keys[i - 1].t;
      const t1 = keys[i].t;
      const span = t1 - t0;
      const f = span > 1e-8 ? (time - t0) / span : 1;
      return keys[i - 1].value + (keys[i].value - keys[i - 1].value) * f;
    }
  }
  return keys[keys.length - 1].value;
}

/**
 * Integral of the number curve on `[t0, t1]`. Empty track integrates `fallback` (usually 1).
 * Constant fallback until the first key, trapezoids between keys, hold last after.
 *
 * @internal @derived
 */
export function integrateClipNumber(
  keys: VFXClipNumberKey[],
  t0: number,
  t1: number,
  fallback: number = 1
): number {
  if (t1 <= t0) {
    return 0;
  }
  if (keys.length === 0) {
    return fallback * (t1 - t0);
  }

  let area = 0;
  const first = keys[0];
  const last = keys[keys.length - 1];
  const preEnd = Math.min(t1, first.t);
  if (preEnd > t0) {
    area += fallback * (preEnd - t0);
  }
  for (let i = 1; i < keys.length; i++) {
    const a = Math.max(t0, keys[i - 1].t);
    const b = Math.min(t1, keys[i].t);
    if (b <= a) {
      continue;
    }
    const fa = sampleClipNumber(keys, a, fallback);
    const fb = sampleClipNumber(keys, b, fallback);
    area += (fa + fb) * 0.5 * (b - a);
  }
  const postStart = Math.max(t0, last.t);
  if (t1 > postStart) {
    area += last.value * (t1 - postStart);
  }
  return area;
}

/** @public */
export function sampleClipTint(keys: VFXClipTintKey[], time: number): string | null {
  if (keys.length === 0 || time < keys[0].t) {
    return null;
  }
  if (keys.length === 1) {
    return keys[0].color;
  }
  for (let i = 1; i < keys.length; i++) {
    if (time <= keys[i].t) {
      const t0 = keys[i - 1].t;
      const t1 = keys[i].t;
      const span = t1 - t0;
      const f = span > 1e-8 ? (time - t0) / span : 1;
      tmpColorA.set(keys[i - 1].color);
      tmpColorB.set(keys[i].color);
      tmpColorA.lerp(tmpColorB, f);
      return `#${tmpColorA.getHexString()}`;
    }
  }
  return keys[keys.length - 1].color;
}

/** @internal @derived */
export function lastClipKeyframeTime(emitter: VFXEmitterSettings): number {
  let max = 0;
  for (const channel of CLIP_NUMBER_CHANNELS) {
    for (const key of normalizeClipNumberKeys(emitter[channel])) {
      max = Math.max(max, key.t);
    }
  }
  for (const key of normalizeClipTintKeys(emitter.clipColor)) {
    max = Math.max(max, key.t);
  }
  return max;
}
