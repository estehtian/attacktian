/**
 * Utility module for VFX clip-domain timing: each emitter's start and stop window, burst times, and the preview clip
 * length. Distinct from particle lifetime (fade, colour, spritesheet).
 *
 * @gotcha `resolveEmitterStop` lets `endTime` override `delay` plus `duration`, so changing `duration` alone does
 * nothing once `endTime` is set; write all three with `emitterWindowPatch`.
 *
 * @remarks
 * `computeVfxClipDuration` ignores `loop`, skips emitters that are sub-emitter targets (their lifetimes are added
 * to the parent's window) and never returns less than 0.25 s.
 *
 * @module
 */

import { lastClipKeyframeTime } from './clipKeyframes.js';

import type { VFXDefinitionJSON, VFXEmitterSettings } from './types.js';

const MIN_CLIP_DURATION = 0.25;

/** @public */
export function resolveEmitterStart(emitter: VFXEmitterSettings): number {
  return Math.max(0, emitter.delay ?? 0);
}

/**
 * Clip-time stop. `endTime` wins when set; otherwise `delay + duration`.
 *
 * @public
 */
export function resolveEmitterStop(emitter: VFXEmitterSettings): number {
  const start = resolveEmitterStart(emitter);
  if (typeof emitter.endTime === 'number' && Number.isFinite(emitter.endTime)) {
    return Math.max(start, emitter.endTime);
  }
  return start + (emitter.duration ?? 1);
}

/** @public */
export function resolveEmitterDuration(emitter: VFXEmitterSettings): number {
  return Math.max(0, resolveEmitterStop(emitter) - resolveEmitterStart(emitter));
}

/** @public */
export function normalizeEmitterBursts(bursts: number[] | undefined): number[] {
  if (!bursts || bursts.length === 0) {
    return [];
  }
  const unique = new Set<number>();
  for (const time of bursts) {
    if (typeof time === 'number' && Number.isFinite(time) && time >= 0) {
      unique.add(time);
    }
  }
  return [...unique].sort((a, b) => a - b);
}

/**
 * Patch delay/duration/endTime so start and stop stay consistent.
 *
 * @public
 */
export function emitterWindowPatch(start: number, stop: number): Pick<VFXEmitterSettings, 'delay' | 'duration' | 'endTime'> {
  const delay = Math.max(0, start);
  const endTime = Math.max(delay, stop);
  return {
    delay,
    endTime,
    duration: endTime - delay,
  };
}

/**
 * One emission window plus the longest particle lifetime (and extra bursts).
 *
 * @public
 */
export function computeEmitterClipEnd(emitter: VFXEmitterSettings): number {
  const stop = resolveEmitterStop(emitter);
  const bursts = normalizeEmitterBursts(emitter.bursts);
  const lastBurst = bursts.length > 0 ? bursts[bursts.length - 1] : 0;
  const lifetimeMax = emitter.particlesLifetime?.[1] ?? 1;
  return Math.max(stop, lastBurst, lastClipKeyframeTime(emitter)) + lifetimeMax;
}

function subEmitterTargetIndices(emitters: readonly VFXEmitterSettings[]): Set<number> {
  const targets = new Set<number>();
  for (const emitter of emitters) {
    for (const link of emitter.subEmitters ?? []) {
      const index = typeof link.emitterIndex === 'number' ? Math.floor(link.emitterIndex) : 0;
      if (index >= 0) {
        targets.add(index);
      }
    }
  }
  return targets;
}

function maxSubEmitterTail(
  emitters: readonly VFXEmitterSettings[],
  emitterIndex: number,
  visiting: Set<number> = new Set()
): number {
  if (emitterIndex < 0 || emitterIndex >= emitters.length || visiting.has(emitterIndex)) {
    return 0;
  }
  visiting.add(emitterIndex);
  const emitter = emitters[emitterIndex];
  let tail = 0;
  for (const link of emitter.subEmitters ?? []) {
    const childIndex = typeof link.emitterIndex === 'number' ? Math.floor(link.emitterIndex) : 0;
    const child = emitters[childIndex];
    if (!child) {
      continue;
    }
    const childLife = child.particlesLifetime?.[1] ?? 1;
    tail = Math.max(tail, childLife + maxSubEmitterTail(emitters, childIndex, visiting));
  }
  visiting.delete(emitterIndex);
  return tail;
}

/**
 * Preview clip length independent of `emitter.loop`. Restart after this so one-shots replay.
 * Sub-emitter targets do not add their own clip window; parent windows include child lifetimes.
 *
 * @public
 */
export function computeVfxClipDuration(
  definition: Pick<VFXDefinitionJSON, 'emitters'> | undefined
): number {
  const emitters = definition?.emitters ?? [];
  const targets = subEmitterTargetIndices(emitters);
  let maxEnd = MIN_CLIP_DURATION;
  for (let i = 0; i < emitters.length; i++) {
    if (targets.has(i)) {
      continue;
    }
    maxEnd = Math.max(maxEnd, computeEmitterClipEnd(emitters[i]) + maxSubEmitterTail(emitters, i));
  }
  return maxEnd;
}
