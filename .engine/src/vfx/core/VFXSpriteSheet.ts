/**
 * Sprite-sheet (flipbook) frame and UV helpers shared by the WebGL and WebGPU particle backends: CPU, GLSL and TSL
 * versions of the same math, plus the alpha-map sampling setup.
 *
 * @gotcha The frame math exists three times (`computeSpriteFrame`, `SPRITE_SHEET_GLSL`, `spriteSheetUv`): change
 * them together or backends and previews disagree on the frame.
 * @gotcha Row order depends on the texture's flipY (true for loader textures, false for KTX2); feed the shader
 * `spriteSheetFlipYUniform`, or frame 0 is not the top-left cell.
 *
 * @remarks
 * Grids are authored left-to-right, top-to-bottom. GL v = 0 is the bottom of the uploaded image, so flipY selects
 * which row mapping keeps frame 0 in the authored top-left. Playback is either lifetime-driven (progress times cycles)
 * or fps-driven (age times fps), optionally offset by a per-particle hash, within an inclusive start and end frame.
 *
 * @module
 */

import * as THREE from 'three';
import { clamp, float, floor, fract, mix, mod, select, vec2 } from 'three/tsl';

import { SpriteSheetMode } from '../types.js';

import type { Node } from 'three/webgpu';

type FloatNode = Node<'float'>;
type Vec2Node = Node<'vec2'>;

/** @internal @derived */
export interface SpriteSheetComputeSettings {
  columns: number;
  rows: number;
  mode: SpriteSheetMode;
  cycles: number;
  fps: number;
  randomStart: boolean;
  seed?: number;
  /** Inclusive first frame. Default 0. */
  startFrame?: number;
  /** Inclusive last frame. Default last cell of the grid. */
  endFrame?: number;
}

/** @internal @derived */
export interface SpriteSheetUvRect {
  offset: [number, number];
  scale: [number, number];
}

/**
 * Fractional part matching GLSL `fract`.
 *
 * @internal @derived
 */
export function fract11(value: number): number {
  return value - Math.floor(value);
}

/**
 * Deterministic 0..1 hash used for random start frames.
 * Mirrors `vfxHash11` in {@link SPRITE_SHEET_GLSL}.
 *
 * @internal @derived
 */
export function hash11(p: number): number {
  let x = fract11(p * 0.1031);
  x *= x + 33.33;
  x *= x + x;
  return fract11(x);
}

function positiveMod(value: number, modulus: number): number {
  if (modulus <= 0) {
    return 0;
  }
  return ((value % modulus) + modulus) % modulus;
}

function resolveFrameRange(
  columns: number,
  rows: number,
  startFrame: number | undefined,
  endFrame: number | undefined
): { start: number; rangeCount: number } {
  const frameCount = Math.max(1, columns * rows);
  const start = Math.min(Math.max(0, Math.floor(startFrame ?? 0)), frameCount - 1);
  const rawEnd = endFrame === undefined || endFrame < 0 ? frameCount - 1 : Math.floor(endFrame);
  const end = Math.min(Math.max(start, rawEnd), frameCount - 1);
  return { start, rangeCount: end - start + 1 };
}

/**
 * Discrete flipbook frame index matching the vertex-shader math.
 *
 * @param progress - Eased 0..1 particle lifetime (`vProgress`)
 * @param age - Particle age in seconds
 * @param settings - Grid and playback settings
 * @internal @derived
 */
export function computeSpriteFrame(
  progress: number,
  age: number,
  settings: SpriteSheetComputeSettings
): number {
  const columns = Math.max(1, settings.columns);
  const rows = Math.max(1, settings.rows);
  const { start, rangeCount } = resolveFrameRange(
    columns,
    rows,
    settings.startFrame,
    settings.endFrame
  );
  const baseFrame = settings.mode === SpriteSheetMode.Fps
    ? Math.floor(age * settings.fps)
    : Math.floor(progress * settings.cycles * rangeCount);
  const randomOffset = settings.randomStart
    ? Math.floor(hash11(settings.seed ?? 0) * rangeCount)
    : 0;
  return start + positiveMod(baseFrame + randomOffset, rangeCount);
}

/**
 * UV offset and scale for a grid cell. Frame 0 is the authored top-left for both `flipY` values.
 *
 * @internal @derived
 */
export function spriteFrameToUvRect(
  frame: number,
  columns: number,
  rows: number,
  flipY: boolean
): SpriteSheetUvRect {
  const cols = Math.max(1, columns);
  const rws = Math.max(1, rows);
  const wrapped = positiveMod(frame, cols * rws);
  const col = wrapped % cols;
  const row = Math.floor(wrapped / cols);
  const offsetY = flipY
    ? 1 - (row + 1) / rws
    : row / rws;
  return {
    offset: [col / cols, offsetY],
    scale: [1 / cols, 1 / rws],
  };
}

/**
 * Shared VFX alpha-map sampling setup: sRGB, clamp, linear min/mag, no mipmaps.
 *
 * @gotcha Mutates the texture in place, so never pass a texture other materials sample with different settings.
 * @public
 */
export function normalizeVFXAlphaTexture(texture: THREE.Texture): void {
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
}

/**
 * `1` when the uploaded image has authored top at `v = 1` (TextureLoader); `0` for KTX2.
 *
 * @internal @derived
 */
export function spriteSheetFlipYUniform(texture: THREE.Texture | undefined): number {
  return texture?.flipY === false ? 0 : 1;
}

/** @internal @derived */
export const SPRITE_SHEET_GLSL = /* glsl */`
float vfxHash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

vec2 vfxSpriteSheetUv(
  vec2 uvCoord,
  vec2 grid,
  int mode,
  float cycles,
  float fps,
  float progress,
  float age,
  float randomStart,
  float flipY,
  float seed,
  float startFrame,
  float endFrame
) {
  float columns = max(grid.x, 1.0);
  float rows = max(grid.y, 1.0);
  float frameCount = columns * rows;
  float start = clamp(floor(startFrame), 0.0, frameCount - 1.0);
  float rawEnd = endFrame < 0.0 ? frameCount - 1.0 : floor(endFrame);
  float end = clamp(max(start, rawEnd), start, frameCount - 1.0);
  float rangeCount = end - start + 1.0;
  float lifetimeFrame = floor(progress * cycles * rangeCount);
  float fpsFrame = floor(age * fps);
  float frame = mix(lifetimeFrame, fpsFrame, float(mode));
  float randomOffset = mix(0.0, floor(vfxHash11(seed) * rangeCount), randomStart);
  frame = start + mod(frame + randomOffset, rangeCount);
  float col = mod(frame, columns);
  float row = floor(frame / columns);
  vec2 scale = vec2(1.0 / columns, 1.0 / rows);
  float offsetYFlip = 1.0 - (row + 1.0) / rows;
  float offsetYNoFlip = row / rows;
  vec2 offset = vec2(col / columns, mix(offsetYNoFlip, offsetYFlip, flipY));
  return uvCoord * scale + offset;
}
`;

/**
 * TSL twin of {@link hash11} / `vfxHash11`.
 *
 * @internal @derived
 */
export function tslHash11(p: FloatNode): FloatNode {
  const x = fract(p.mul(0.1031)) as FloatNode;
  const y = x.mul(x.add(33.33)) as FloatNode;
  const z = y.mul(y.add(y)) as FloatNode;
  return fract(z) as FloatNode;
}

/**
 * TSL equivalent of {@link SPRITE_SHEET_GLSL} `vfxSpriteSheetUv`.
 *
 * @internal @derived
 */
export function spriteSheetUv(
  uvCoord: Vec2Node,
  grid: Vec2Node,
  mode: FloatNode,
  cycles: FloatNode,
  fps: FloatNode,
  progress: FloatNode,
  age: FloatNode,
  randomStart: FloatNode,
  flipY: FloatNode,
  seed: FloatNode,
  startFrame: FloatNode,
  endFrame: FloatNode
): Vec2Node {
  const columns = select(grid.x.lessThan(1.0), float(1.0), grid.x) as FloatNode;
  const rows = select(grid.y.lessThan(1.0), float(1.0), grid.y) as FloatNode;
  const frameCount = columns.mul(rows) as FloatNode;
  const startClamped = clamp(floor(startFrame), float(0.0), frameCount.sub(1.0)) as FloatNode;
  const rawEnd = select(endFrame.lessThan(0.0), frameCount.sub(1.0), floor(endFrame)) as FloatNode;
  const endClamped = clamp(select(rawEnd.lessThan(startClamped), startClamped, rawEnd), startClamped, frameCount.sub(1.0)) as FloatNode;
  const rangeCount = endClamped.sub(startClamped).add(1.0) as FloatNode;
  const lifetimeFrame = floor(progress.mul(cycles).mul(rangeCount)) as FloatNode;
  const fpsFrame = floor(age.mul(fps)) as FloatNode;
  const frameBase = mix(lifetimeFrame, fpsFrame, mode) as FloatNode;
  const randomOffset = mix(
    float(0.0),
    floor((tslHash11(seed) as FloatNode).mul(rangeCount)) as FloatNode,
    randomStart
  ) as FloatNode;
  const frame = startClamped.add(mod(frameBase.add(randomOffset), rangeCount)) as FloatNode;
  const col = mod(frame, columns) as FloatNode;
  const row = floor(frame.div(columns)) as FloatNode;
  const scale = vec2(float(1.0).div(columns), float(1.0).div(rows));
  const offsetYFlip = float(1.0).sub(row.add(1.0).div(rows)) as FloatNode;
  const offsetYNoFlip = row.div(rows) as FloatNode;
  const offset = vec2(col.div(columns), mix(offsetYNoFlip, offsetYFlip, flipY));
  return uvCoord.mul(scale).add(offset) as Vec2Node;
}
