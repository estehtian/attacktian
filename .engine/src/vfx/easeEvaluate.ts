/**
 * CPU easing and fade-alpha evaluation that mirrors the GPU particle shaders, used by editor curve previews.
 *
 * @gotcha Each curve is duplicated in GLSL (`glslEasings`) and TSL (`applyEasing`); edit all three together or the
 * editor preview stops matching what particles do.
 *
 * @module
 */

import type { EaseFunction } from './types.js';

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function easeOutBounce(t: number): number {
  if (t < 1 / 2.75) {
    return 7.5625 * t * t;
  }
  if (t < 2 / 2.75) {
    t -= 1.5 / 2.75;
    return 7.5625 * t * t + 0.75;
  }
  if (t < 2.5 / 2.75) {
    t -= 2.25 / 2.75;
    return 7.5625 * t * t + 0.9375;
  }
  t -= 2.625 / 2.75;
  return 7.5625 * t * t + 0.984375;
}

/**
 * GLSL `smoothstep`.
 *
 * @internal @derived
 */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  const span = edge1 - edge0;
  if (Math.abs(span) < 1e-8) {
    return x < edge0 ? 0 : 1;
  }
  const t = clamp01((x - edge0) / span);
  return t * t * (3 - 2 * t);
}

/**
 * CPU easing matching `applyEasing` in the particle shaders.
 *
 * @internal @derived
 */
export function evaluateEase(easeFunction: EaseFunction | undefined, t: number): number {
  const x = clamp01(t);
  const one = 1;
  switch (easeFunction ?? 'easeLinear') {
    case 'easeLinear':
    case 'easeInPower1':
    case 'easeInOutPower1':
      return x;
    case 'easeOutPower1':
      return one - (one - x);
    case 'easeInPower2':
    case 'easeInQuad':
      return x * x;
    case 'easeOutPower2':
      return 1 - (1 - x) ** 2;
    case 'easeInOutPower2':
      return x < 0.5 ? 2 * x * x : 1 - ((-2 * x + 2) ** 2) / 2;
    case 'easeInPower3':
    case 'easeInCubic':
      return x * x * x;
    case 'easeOutPower3':
      return 1 - (1 - x) ** 3;
    case 'easeInOutPower3':
      return x < 0.5 ? 4 * x * x * x : 1 - ((-2 * x + 2) ** 3) / 2;
    case 'easeInPower4':
    case 'easeInQuart':
      return x * x * x * x;
    case 'easeOutPower4':
      return 1 - (1 - x) ** 4;
    case 'easeInOutPower4':
      return x < 0.5 ? 8 * x * x * x * x : 1 - ((-2 * x + 2) ** 4) / 2;
    case 'easeOutQuad':
      return x * (2 - x);
    case 'easeInOutQuad':
      return x < 0.5 ? 2 * x * x : -1 + (4 - 2 * x) * x;
    case 'easeOutCubic': {
      const t1 = x - 1;
      return 1 + t1 * t1 * t1;
    }
    case 'easeInOutCubic':
      return x < 0.5
        ? 4 * x * x * x
        : (x - 1) * (2 * x - 2) * (2 * x - 2) + 1;
    case 'easeOutQuart': {
      const t1 = x - 1;
      return 1 - t1 * t1 * t1 * t1;
    }
    case 'easeInOutQuart': {
      const t1 = x - 1;
      return x < 0.5 ? 8 * x * x * x * x : 1 - 8 * t1 * t1 * t1 * t1;
    }
    case 'easeInQuint':
      return x * x * x * x * x;
    case 'easeOutQuint': {
      const t1 = x - 1;
      return 1 + t1 * t1 * t1 * t1 * t1;
    }
    case 'easeInOutQuint': {
      const t1 = x - 1;
      return x < 0.5 ? 16 * x * x * x * x * x : 1 + 16 * t1 * t1 * t1 * t1 * t1;
    }
    case 'easeInSine':
      return -1 * Math.cos(x * Math.PI * 0.5) + 1;
    case 'easeOutSine':
      return Math.sin(x * Math.PI * 0.5);
    case 'easeInOutSine':
      return -0.5 * (Math.cos(Math.PI * x) - 1);
    case 'easeInExpo':
      return x === 0 ? 0 : 2 ** (10 * (x - 1));
    case 'easeOutExpo':
      return x === 1 ? 1 : 1 - 2 ** (-10 * x);
    case 'easeInOutExpo':
      if (x === 0 || x === 1) return x;
      return x < 0.5
        ? 0.5 * (2 ** ((20 * x) - 10))
        : 0.5 * (-(2 ** ((-20 * x) + 10)) + 2);
    case 'easeInCirc':
      return -1 * (Math.sqrt(1 - x * x) - 1);
    case 'easeOutCirc': {
      const t1 = x - 1;
      return Math.sqrt(1 - t1 * t1);
    }
    case 'easeInOutCirc': {
      const t1 = 2 * x;
      const t2 = t1 - 2;
      return x < 0.5
        ? -0.5 * (Math.sqrt(1 - t1 * t1) - 1)
        : 0.5 * (Math.sqrt(1 - t2 * t2) + 1);
    }
    case 'easeInElastic':
      if (x === 0 || x === 1) return x;
      return -(2 ** (10 * (x - 1))) * Math.sin((x - 1.075) * (2 * Math.PI) / 0.3);
    case 'easeOutElastic':
      if (x === 0 || x === 1) return x;
      return (2 ** (-10 * x)) * Math.sin((x - 0.075) * (2 * Math.PI) / 0.3) + 1;
    case 'easeInOutElastic':
      if (x < 0.5) {
        return -0.5 * (2 ** (20 * x - 10)) * Math.sin((20 * x - 11.125) * (2 * Math.PI) / 4.5);
      }
      return (2 ** (-20 * x + 10)) * Math.sin((20 * x - 11.125) * (2 * Math.PI) / 4.5) * 0.5 + 1;
    case 'easeInBack': {
      const s = 1.70158;
      return x * x * ((s + 1) * x - s);
    }
    case 'easeOutBack': {
      const s = 1.70158;
      const t1 = x - 1;
      return t1 * t1 * ((s + 1) * t1 + s) + 1;
    }
    case 'easeInOutBack': {
      const s = 1.70158 * 1.525;
      const doubled = x * 2;
      if (doubled < 1) {
        return 0.5 * (doubled * doubled * ((s + 1) * doubled - s));
      }
      const t1 = doubled - 2;
      return 0.5 * (t1 * t1 * ((s + 1) * t1 + s) + 2);
    }
    case 'easeInBounce':
      return 1 - easeOutBounce(1 - x);
    case 'easeOutBounce':
      return easeOutBounce(x);
    case 'easeInOutBounce':
      return x < 0.5
        ? (1 - easeOutBounce(1 - 2 * x)) * 0.5
        : (1 + easeOutBounce(2 * x - 1)) * 0.5;
    default:
      return x;
  }
}

/**
 * Opacity over raw lifetime, matching the particle fragment shader:
 * ease(progress) then `smoothstep(0, fadeIn, p) * smoothstep(1.01, fadeOut, p)`.
 *
 * @public
 */
export function evaluateFadeAlpha(
  progress: number,
  fadeAlpha: [number, number] | undefined,
  easeFunction: EaseFunction | undefined
): number {
  const fade = fadeAlpha ?? [0, 1];
  const eased = evaluateEase(easeFunction, progress);
  return smoothstep(0, fade[0], eased) * smoothstep(1.01, fade[1], eased);
}
