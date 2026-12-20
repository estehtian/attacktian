/**
 * Lifetime colour ramp helpers: resolve authored stops, sample them on the CPU, pack them into GPU uniforms,
 * and GLSL/TSL samplers. Used by emitters, particle pools and the editor.
 *
 * @gotcha At most `MAX_COLOR_RAMP_STOPS` stops are kept (extras dropped); fewer than 2 valid stops falls back
 * to the first start and end colour.
 * @gotcha GPU samplers use each particle's own start colour in place of the first stop; only `sampleColorRamp`
 * (CPU) reads that stop's colour.
 *
 * @remarks
 * GLSL and TSL samplers walk the stops from 1 upward so later segments overwrite earlier ones. A pool ramp whose
 * stops all sit at t = 1 (see `resolvePoolColorRamp`) therefore keeps each particle's start colour for its whole life.
 *
 * @module
 */

import * as THREE from 'three';
import { clamp, float, mix, select } from 'three/tsl';

import type { VFXEmitterSettings, VFXRampStop } from './types.js';
import type { Node } from 'three/webgpu';

/** @public */
export const MAX_COLOR_RAMP_STOPS = 8;

const tmpColor = new THREE.Color();

/** @public */
export function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function isColorRampStop(value: unknown): value is VFXRampStop {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const stop = value as VFXRampStop;
  return typeof stop.t === 'number' && typeof stop.color === 'string';
}

/**
 * Sorted, clamped stops. Falls back to the first start/end colours, then white.
 *
 * @public
 */
export function resolveColorRamp(
  settings: Pick<VFXEmitterSettings, 'colorRamp' | 'colorStart' | 'colorEnd'> | undefined
): VFXRampStop[] {
  const authored = settings?.colorRamp?.filter(isColorRampStop) ?? [];
  if (authored.length >= 2) {
    return authored
      .slice(0, MAX_COLOR_RAMP_STOPS)
      .map((stop) => ({ t: clamp01(stop.t), color: stop.color }))
      .sort((a, b) => a.t - b.t);
  }

  const start = settings?.colorStart?.[0] ?? '#ffffff';
  const end = settings?.colorEnd?.[0] ?? start;
  return [
    { t: 0, color: start },
    { t: 1, color: end },
  ];
}

/**
 * Piecewise-linear sample of a resolved ramp.
 *
 * @public
 */
export function sampleColorRamp(stops: VFXRampStop[], t: number): THREE.Color {
  const progress = clamp01(t);
  if (stops.length === 0) {
    return new THREE.Color('#ffffff');
  }
  if (stops.length === 1 || progress <= stops[0].t) {
    return new THREE.Color(stops[0].color);
  }

  for (let i = 1; i < stops.length; i++) {
    if (progress <= stops[i].t) {
      const t0 = stops[i - 1].t;
      const t1 = stops[i].t;
      const span = t1 - t0;
      const f = span > 1e-6 ? (progress - t0) / span : 1;
      return new THREE.Color(stops[i - 1].color).lerp(new THREE.Color(stops[i].color), f);
    }
  }

  return new THREE.Color(stops[stops.length - 1].color);
}

/** @internal @derived */
export interface PackedColorRamp {
  count: number;
  times: number[];
  colors: THREE.Vector3[];
}

/**
 * Pack a ramp into GPU uniform arrays of length {@link MAX_COLOR_RAMP_STOPS}.
 *
 * @internal @derived
 */
export function packColorRamp(stops: VFXRampStop[]): PackedColorRamp {
  const resolved = stops.length >= 2
    ? stops.slice(0, MAX_COLOR_RAMP_STOPS)
    : resolveColorRamp(undefined);
  const times = new Array<number>(MAX_COLOR_RAMP_STOPS).fill(0);
  const colors = Array.from({ length: MAX_COLOR_RAMP_STOPS }, () => new THREE.Vector3(1, 1, 1));
  for (let i = 0; i < resolved.length; i++) {
    times[i] = resolved[i].t;
    tmpColor.set(resolved[i].color);
    colors[i].set(tmpColor.r, tmpColor.g, tmpColor.b);
  }
  if (resolved.length > 0) {
    const last = resolved.length - 1;
    for (let i = resolved.length; i < MAX_COLOR_RAMP_STOPS; i++) {
      times[i] = times[last];
      colors[i].copy(colors[last]);
    }
  }
  return { count: resolved.length, times, colors };
}

/** @internal @derived */
export const COLOR_RAMP_GLSL = /* glsl */`
vec3 vfxSampleColorRamp(
  float t,
  int count,
  float times[8],
  vec3 colors[8],
  vec3 colorStart,
  vec3 colorEnd
) {
  if (count < 2) {
    return mix(colorStart, colorEnd, t);
  }
  vec3 result = colorStart;
  for (int i = 1; i < 8; i++) {
    if (i < count && t > times[i - 1]) {
      float t0 = times[i - 1];
      float t1 = times[i];
      float span = t1 - t0;
      float f = span > 0.000001 ? clamp((t - t0) / span, 0.0, 1.0) : 1.0;
      vec3 c0 = i == 1 ? colorStart : colors[i - 1];
      result = mix(c0, colors[i], f);
    }
  }
  if (t <= times[0]) {
    return colorStart;
  }
  return result;
}
`;

type FloatNode = Node<'float'>;
type Vec3Node = Node<'vec3'>;

function rampSegmentColor(
  t: FloatNode,
  t0: FloatNode,
  t1: FloatNode,
  c0: Vec3Node,
  c1: Vec3Node
): Vec3Node {
  const span = t1.sub(t0) as FloatNode;
  const f = select(
    span.greaterThan(0.000001),
    clamp(t.sub(t0).div(span), 0.0, 1.0),
    float(1.0)
  ) as FloatNode;
  return mix(c0, c1, f) as Vec3Node;
}

/**
 * TSL equivalent of {@link COLOR_RAMP_GLSL} `vfxSampleColorRamp`.
 * Walk i = 1..7 so later segments overwrite. Walking 7..1 leaves every
 * t after the first stop on the first pair of colours.
 * `colorStart` replaces the first authored stop so clip-time tint can vary per particle.
 *
 * @internal @derived
 */
export function tslSampleColorRamp(
  t: FloatNode,
  count: FloatNode,
  times: FloatNode[],
  colors: Vec3Node[],
  colorStart: Vec3Node,
  colorEnd: Vec3Node
): Vec3Node {
  const fallback = mix(colorStart, colorEnd, t) as Vec3Node;
  let result = colorStart;
  for (let i = 1; i <= 7; i++) {
    const inRange = count.greaterThan(float(i)).and(t.greaterThan(times[i - 1]));
    const c0 = i === 1 ? colorStart : colors[i - 1];
    result = select(
      inRange,
      rampSegmentColor(t, times[i - 1], times[i], c0, colors[i]),
      result
    ) as Vec3Node;
  }
  result = select(t.lessThanEqual(times[0]), colorStart, result) as Vec3Node;
  return select(count.lessThan(2), fallback, result) as Vec3Node;
}

/**
 * Lifetime ramp a GPU pool is created with: an explicit particle-level ramp (presets use it, e.g. to
 * keep each particle's own start colour), else the first emitter's ramp, else the particle settings.
 *
 * @internal @derived
 */
export function resolvePoolColorRamp(
  particles: { colorRamp?: VFXRampStop[] } & Pick<VFXEmitterSettings, 'colorStart' | 'colorEnd'>,
  emitter: Pick<VFXEmitterSettings, 'colorRamp' | 'colorStart' | 'colorEnd'> | undefined
): VFXRampStop[] {
  if (Array.isArray(particles.colorRamp) && particles.colorRamp.filter(isColorRampStop).length >= 2) {
    return resolveColorRamp({ colorRamp: particles.colorRamp });
  }
  return resolveColorRamp(emitter ?? particles);
}
