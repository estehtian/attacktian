/**
 * Defaults and on/off weight for an emitter's point light, read by `VFXEmitterCore`. The light is on from the delay
 * until the clip ends (emission plus longest particle lifetime), forever if looping.
 *
 * @module
 */

import { computeEmitterClipEnd, resolveEmitterStart } from './clipTime.js';

import type { VFXEmitterSettings } from './types.js';

/** @public */
export const DEFAULT_VFX_LIGHT_COLOR = '#ffffff';
/** @public */
export const DEFAULT_VFX_LIGHT_INTENSITY = 8;
/** @public */
export const DEFAULT_VFX_LIGHT_DISTANCE = 10;
/** @public */
export const DEFAULT_VFX_LIGHT_DECAY = 2;

/** @internal @derived */
export function resolveVfxEmitterLightEnd(emitter: VFXEmitterSettings): number {
  if (emitter.loop) {
    return Number.POSITIVE_INFINITY;
  }
  return computeEmitterClipEnd(emitter);
}

/**
 * 1 while the emitter should light the scene, otherwise 0.
 * Preview forces `loop: false`, so Auto-Replay uses the finite clip window.
 *
 * @gotcha The weight is 0 whenever the emitter is not emitting, so stopping emission cuts the light at once even
 * while particles are still fading.
 * @internal @derived
 */
export function vfxEmitterLightWeight(
  emitter: VFXEmitterSettings,
  clipTime: number,
  emitting: boolean = true
): number {
  if (emitter.emitLight !== true || !emitting) {
    return 0;
  }
  const start = resolveEmitterStart(emitter);
  if (clipTime + 1e-4 < start) {
    return 0;
  }
  const end = resolveVfxEmitterLightEnd(emitter);
  if (Number.isFinite(end) && clipTime - 1e-4 > end) {
    return 0;
  }
  return 1;
}
