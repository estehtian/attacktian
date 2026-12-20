/**
 * Analytic ballistic collision of VFX particles with an oriented plane (plus up to four finite extra rectangles):
 * a CPU solver, its GLSL and TSL twins, and the extra-plane atlas packing. Particle shaders and sub-emitter
 * prediction solve the same quadratic.
 *
 * @gotcha The CPU solver (`evaluateVfxPlaneCollision`), `PLANE_COLLISION_GLSL` and `tslCollidePlane` must stay
 * identical; change one alone and sub-emitter timing drifts from what the GPU draws.
 * @gotcha Only collision mode plane collides; world is reserved and behaves like none (see `vfxCollisionGpuEnabled`).
 * @gotcha The authored plane is baked to world space per particle at spawn, so moving the emitter later does not move
 * the plane for particles already alive.
 *
 * @remarks
 * The plane is authored in emitter space: dot(planeNormal, pLocal) = planeY. At spawn it is baked into world space
 * (dot(nWorld, p) = d) so shared particle pools can host several VFX instances at different heights. The default
 * world-up normal keeps the plane height a floor offset from the emitter. Impacts solve the quadratic along the
 * normal, which makes every solver orientation-agnostic. At most `VFX_COLLISION_MAX_BOUNCES` bounces and
 * `VFX_COLLISION_MAX_EXTRA_PLANES` extra rectangles are considered. A particle born under the emitter plane resolves
 * the contact at t = 0 (killed, or sliding); extra planes never apply that rule. Extra rectangles are one-sided from
 * their normal unless two-sided.
 *
 * @module
 */

import * as THREE from 'three';
import * as TSL from 'three/tsl';

import type { VFXCollisionMode, VFXCollisionSettings } from './types.js';
import type { Node } from 'three/webgpu';

/** @internal @derived */
export const VFX_COLLISION_MAX_BOUNCES = 8;
/** @internal @derived */
export const VFX_COLLISION_MAX_EXTRA_PLANES = 4;
/**
 * RGBA texels per extra plane in the spawn atlas: n+d, center+signedHalfW, tangent+halfH.
 *
 * @internal @derived
 */
export const VFX_EXTRA_PLANE_TEXELS = 3;
/** @internal @derived */
export const VFX_EXTRA_PLANE_ATLAS_WIDTH = VFX_COLLISION_MAX_EXTRA_PLANES * VFX_EXTRA_PLANE_TEXELS;
/** @internal @derived */
export const VFX_PLANE_IMPACT_EPS = 1e-4;

/** @public @derived reachable */
export type Vec3Tuple = [number, number, number];

/**
 * Finite world rectangle baked at spawn. One-sided from `+planeNormal` unless `twoSided`.
 *
 * @public @derived reachable
 */
export interface WorldVfxExtraPlane {
  planeNormal: Vec3Tuple;
  /** Plane constant `d` in `dot(n, p) = d`. */
  planeY: number;
  center: Vec3Tuple;
  /** Unit in-plane X (local width axis). */
  tangent: Vec3Tuple;
  halfWidth: number;
  halfHeight: number;
  twoSided: boolean;
}

/** @internal @derived */
export interface NormalizedVFXCollision {
  mode: VFXCollisionMode;
  planeY: number;
  planeNormal: Vec3Tuple;
  restitution: number;
  restitutionVariance: number;
  friction: number;
  killOnCollide: boolean;
  maxBounces: number;
  maxExtraPlanes: number;
  extraPlaneGroup: string;
}

/** @internal @derived */
export const DEFAULT_VFX_COLLISION: NormalizedVFXCollision = {
  mode: 'none',
  planeY: 0,
  planeNormal: [0, 1, 0],
  restitution: 0,
  restitutionVariance: 0,
  friction: 0,
  killOnCollide: true,
  maxBounces: 0,
  maxExtraPlanes: VFX_COLLISION_MAX_EXTRA_PLANES,
  extraPlaneGroup: '',
};

/** @internal @derived */
export interface VFXPlaneCollisionResult {
  position: Vec3Tuple;
  velocity: Vec3Tuple;
  dead: boolean;
  /** First impact time in seconds, or `-1` if the particle never hits. */
  firstImpactTime: number;
  /** First emitter-plane impact, or `-1` if the arc never hits that plane. */
  firstEmitterImpactTime: number;
  /** First extra-plane impact, or `-1` if the arc never hits a rectangle. */
  firstExtraImpactTime: number;
  bounceCount: number;
}

type FloatNode = Node<'float'>;
type Vec3Node = Node<'vec3'>;
type Vec4Node = Node<'vec4'>;

function finiteNumber(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function unitFraction(value: number | undefined, fallback: number): number {
  return Math.min(1, Math.max(0, finiteNumber(value, fallback)));
}

/**
 * Unit plane normal; degenerate input falls back to world up.
 *
 * @public
 */
export function normalizeVFXPlaneNormal(normal?: readonly number[] | null): Vec3Tuple {
  const x = finiteNumber(normal?.[0], 0);
  const y = finiteNumber(normal?.[1], 0);
  const z = finiteNumber(normal?.[2], 0);
  const length = Math.sqrt(x * x + y * y + z * z);
  if (length < 1e-6) {
    return [...DEFAULT_VFX_COLLISION.planeNormal];
  }
  return [x / length, y / length, z / length];
}

/** @internal @derived */
export function normalizeVFXCollision(
  collision?: Partial<VFXCollisionSettings> | Partial<NormalizedVFXCollision> | null
): NormalizedVFXCollision {
  if (!collision) {
    return { ...DEFAULT_VFX_COLLISION, planeNormal: [...DEFAULT_VFX_COLLISION.planeNormal] };
  }
  const mode = collision.mode;
  return {
    mode: mode === 'plane' || mode === 'world' || mode === 'none' ? mode : 'none',
    planeY: finiteNumber(collision.planeY, DEFAULT_VFX_COLLISION.planeY),
    planeNormal: normalizeVFXPlaneNormal(collision.planeNormal),
    restitution: Math.max(0, finiteNumber(collision.restitution, DEFAULT_VFX_COLLISION.restitution)),
    restitutionVariance: unitFraction(
      collision.restitutionVariance,
      DEFAULT_VFX_COLLISION.restitutionVariance
    ),
    friction: unitFraction(collision.friction, DEFAULT_VFX_COLLISION.friction),
    killOnCollide: collision.killOnCollide ?? DEFAULT_VFX_COLLISION.killOnCollide,
    maxBounces: Math.min(
      VFX_COLLISION_MAX_BOUNCES,
      Math.max(0, Math.floor(finiteNumber(collision.maxBounces, DEFAULT_VFX_COLLISION.maxBounces)))
    ),
    maxExtraPlanes: Math.min(
      VFX_COLLISION_MAX_EXTRA_PLANES,
      Math.max(0, Math.floor(finiteNumber(collision.maxExtraPlanes, DEFAULT_VFX_COLLISION.maxExtraPlanes)))
    ),
    extraPlaneGroup: typeof collision.extraPlaneGroup === 'string' ? collision.extraPlaneGroup : '',
  };
}

/**
 * Per-particle bounce scale. `random` is a stable 0..1 value per particle —
 * `hash11` of the spawn seed on GPU — so variance never flickers between frames.
 *
 * @internal @derived
 */
export function vfxEffectiveRestitution(
  collision: Pick<NormalizedVFXCollision, 'restitution' | 'restitutionVariance'>,
  random: number = 0
): number {
  const jitter = collision.restitutionVariance * Math.min(1, Math.max(0, random));
  return Math.max(0, collision.restitution * (1 - jitter));
}

/**
 * `world` is reserved; only `plane` runs on GPU.
 *
 * @internal @derived
 */
export function vfxCollisionGpuEnabled(collision: NormalizedVFXCollision): boolean {
  return collision.mode === 'plane';
}

function rotateVec3ByQuat(v: Vec3Tuple, q: readonly [number, number, number, number]): Vec3Tuple {
  const [qx, qy, qz, qw] = q;
  const ux = qy * v[2] - qz * v[1];
  const uy = qz * v[0] - qx * v[2];
  const uz = qx * v[1] - qy * v[0];
  const tx = 2 * ux;
  const ty = 2 * uy;
  const tz = 2 * uz;
  return [
    v[0] + qw * tx + (qy * tz - qz * ty),
    v[1] + qw * ty + (qz * tx - qx * tz),
    v[2] + qw * tz + (qx * ty - qy * tx),
  ];
}

/**
 * Bake the authored emitter-space plane into world space at spawn.
 *
 * @param emitterQuaternion - `xyzw` world rotation of the emitter. Identity keeps the
 * authored normal. `planeY` stays a metric offset along that normal, then shifts with
 * the emitter origin so `dot(nWorld, p) = planeY`.
 * @internal @derived
 */
export function worldVfxCollisionPlane(
  collision: Pick<NormalizedVFXCollision, 'planeY' | 'planeNormal'>,
  emitterPosition: Vec3Tuple,
  emitterQuaternion: readonly [number, number, number, number] = [0, 0, 0, 1]
): { planeNormal: Vec3Tuple; planeY: number } {
  const planeNormal = normalizeVFXPlaneNormal(
    rotateVec3ByQuat(collision.planeNormal, emitterQuaternion)
  );
  const planeY = planeNormal[0] * emitterPosition[0]
    + planeNormal[1] * emitterPosition[1]
    + planeNormal[2] * emitterPosition[2]
    + collision.planeY;
  return { planeNormal, planeY };
}

function cross3(a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function orthonormalTangent(normal: Vec3Tuple, tangent: Vec3Tuple): Vec3Tuple {
  const along = dot3(normal, tangent);
  const x = tangent[0] - along * normal[0];
  const y = tangent[1] - along * normal[1];
  const z = tangent[2] - along * normal[2];
  const length = Math.sqrt(x * x + y * y + z * z);
  if (length >= 1e-6) {
    return [x / length, y / length, z / length];
  }
  const axis: Vec3Tuple = Math.abs(normal[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const fallback = cross3(normal, axis);
  const fallbackLength = Math.sqrt(
    fallback[0] * fallback[0] + fallback[1] * fallback[1] + fallback[2] * fallback[2]
  );
  if (fallbackLength < 1e-6) {
    return [1, 0, 0];
  }
  return [fallback[0] / fallbackLength, fallback[1] / fallbackLength, fallback[2] / fallbackLength];
}

/**
 * Unit extra-plane axes and non-negative extents. Degenerate tangents get a perpendicular.
 *
 * @internal @derived
 */
export function normalizeWorldVfxExtraPlane(extra: WorldVfxExtraPlane): WorldVfxExtraPlane {
  const planeNormal = normalizeVFXPlaneNormal(extra.planeNormal);
  return {
    planeNormal,
    planeY: finiteNumber(extra.planeY, 0),
    center: [
      finiteNumber(extra.center[0], 0),
      finiteNumber(extra.center[1], 0),
      finiteNumber(extra.center[2], 0),
    ],
    tangent: orthonormalTangent(planeNormal, [
      finiteNumber(extra.tangent[0], 0),
      finiteNumber(extra.tangent[1], 0),
      finiteNumber(extra.tangent[2], 0),
    ]),
    halfWidth: Math.max(0, finiteNumber(extra.halfWidth, 0)),
    halfHeight: Math.max(0, finiteNumber(extra.halfHeight, 0)),
    twoSided: extra.twoSided === true,
  };
}

/**
 * Pack one extra plane into 3 RGBA texels. Negative `halfWidth` means two-sided.
 *
 * @returns Twelve floats: n.xyz+d, center.xyz+signedHalfW, tangent.xyz+halfH
 * @internal @derived
 */
export function packVfxExtraPlaneTexels(extra: WorldVfxExtraPlane): number[] {
  const plane = normalizeWorldVfxExtraPlane(extra);
  const signedHalfW = plane.twoSided ? -plane.halfWidth : plane.halfWidth;
  return [
    plane.planeNormal[0], plane.planeNormal[1], plane.planeNormal[2], plane.planeY,
    plane.center[0], plane.center[1], plane.center[2], signedHalfW,
    plane.tangent[0], plane.tangent[1], plane.tangent[2], plane.halfHeight,
  ];
}

/**
 * Write up to four extra planes into atlas row `row` (particle instance slot).
 *
 * @internal @derived
 */
export function writeVfxExtraPlaneAtlasRow(
  data: Float32Array,
  row: number,
  planes: readonly WorldVfxExtraPlane[]
): number {
  const count = Math.min(VFX_COLLISION_MAX_EXTRA_PLANES, planes.length);
  const rowOffset = row * VFX_EXTRA_PLANE_ATLAS_WIDTH * 4;
  for (let i = 0; i < VFX_COLLISION_MAX_EXTRA_PLANES; i++) {
    const texelOffset = rowOffset + i * VFX_EXTRA_PLANE_TEXELS * 4;
    if (i < count) {
      const packed = packVfxExtraPlaneTexels(planes[i]);
      for (let c = 0; c < packed.length; c++) {
        data[texelOffset + c] = packed[c];
      }
    } else {
      data.fill(0, texelOffset, texelOffset + VFX_EXTRA_PLANE_TEXELS * 4);
    }
  }
  return count;
}

/**
 * Nearest-filter RGBA32F atlas: width = 4 planes × 3 texels, height = particle slots.
 *
 * @internal @derived
 */
export function createVfxExtraPlaneAtlas(nbParticles: number): {
  texture: THREE.DataTexture;
  data: Float32Array;
} {
  const height = Math.max(1, nbParticles);
  const data = new Float32Array(height * VFX_EXTRA_PLANE_ATLAS_WIDTH * 4);
  const texture = new THREE.DataTexture(
    data,
    VFX_EXTRA_PLANE_ATLAS_WIDTH,
    height,
    THREE.RGBAFormat,
    THREE.FloatType
  );
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.flipY = false;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return { texture, data };
}

function ballisticPosition(
  p0: Vec3Tuple,
  v0: Vec3Tuple,
  g: Vec3Tuple,
  t: number
): Vec3Tuple {
  const tt = t * t;
  return [
    p0[0] + v0[0] * t + 0.5 * g[0] * tt,
    p0[1] + v0[1] * t + 0.5 * g[1] * tt,
    p0[2] + v0[2] * t + 0.5 * g[2] * tt,
  ];
}

function ballisticVelocity(
  v0: Vec3Tuple,
  g: Vec3Tuple,
  t: number
): Vec3Tuple {
  return [
    v0[0] + g[0] * t,
    v0[1] + g[1] * t,
    v0[2] + g[2] * t,
  ];
}

function dot3(a: Vec3Tuple, b: Vec3Tuple): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** Component of `value` that lies in the plane, optionally scaled by friction. */
function tangential(value: Vec3Tuple, normal: Vec3Tuple, scale: number = 1): Vec3Tuple {
  const along = dot3(normal, value);
  return [
    (value[0] - along * normal[0]) * scale,
    (value[1] - along * normal[1]) * scale,
    (value[2] - along * normal[2]) * scale,
  ];
}

/** Push a point onto the plane along the normal. */
function snapToPlane(point: Vec3Tuple, normal: Vec3Tuple, planeY: number): Vec3Tuple {
  const distance = dot3(normal, point) - planeY;
  return [
    point[0] - distance * normal[0],
    point[1] - distance * normal[1],
    point[2] - distance * normal[2],
  ];
}

/**
 * Smallest t in (eps, maxTime] where the ballistic arc crosses `planeY`.
 *
 * @remarks
 * Callers project position, velocity and gravity onto the plane normal, so `y0` / `vy` /
 * `gy` are components along that normal rather than world Y.
 *
 * @returns `-1` when there is no crossing in that window
 * @internal @derived
 */
export function vfxPlaneImpactTime(
  y0: number,
  vy: number,
  gy: number,
  planeY: number,
  maxTime: number = Number.POSITIVE_INFINITY,
  minTime: number = VFX_PLANE_IMPACT_EPS
): number {
  const minT = Math.max(VFX_PLANE_IMPACT_EPS, minTime);
  const c = y0 - planeY;
  if (Math.abs(gy) < 1e-8) {
    if (Math.abs(vy) < 1e-8) {
      return -1;
    }
    const t = -c / vy;
    return t > minT && t <= maxTime ? t : -1;
  }

  const a = 0.5 * gy;
  const disc = vy * vy - 4 * a * c;
  if (disc < 0) {
    return -1;
  }
  const sqrtD = Math.sqrt(disc);
  const inv2a = 1 / (2 * a);
  const t0 = (-vy - sqrtD) * inv2a;
  const t1 = (-vy + sqrtD) * inv2a;
  let best = -1;
  if (t0 > minT && t0 <= maxTime) {
    best = t0;
  }
  if (t1 > minT && t1 <= maxTime && (best < 0 || t1 < best)) {
    best = t1;
  }
  return best;
}

function extraContactValid(
  extra: WorldVfxExtraPlane,
  contact: Vec3Tuple,
  velAtHit: Vec3Tuple
): boolean {
  if (extra.halfWidth <= 0 || extra.halfHeight <= 0) {
    return false;
  }
  const bitangent = cross3(extra.planeNormal, extra.tangent);
  const bitLen = Math.sqrt(bitangent[0] * bitangent[0] + bitangent[1] * bitangent[1] + bitangent[2] * bitangent[2]);
  if (bitLen < 1e-6) {
    return false;
  }
  const bt: Vec3Tuple = [bitangent[0] / bitLen, bitangent[1] / bitLen, bitangent[2] / bitLen];
  const rel: Vec3Tuple = [
    contact[0] - extra.center[0],
    contact[1] - extra.center[1],
    contact[2] - extra.center[2],
  ];
  if (Math.abs(dot3(rel, extra.tangent)) > extra.halfWidth + VFX_PLANE_IMPACT_EPS) {
    return false;
  }
  if (Math.abs(dot3(rel, bt)) > extra.halfHeight + VFX_PLANE_IMPACT_EPS) {
    return false;
  }
  if (!extra.twoSided && dot3(extra.planeNormal, velAtHit) >= -VFX_PLANE_IMPACT_EPS) {
    return false;
  }
  return true;
}

interface PlaneHit {
  t: number;
  normal: Vec3Tuple;
  planeY: number;
  kind: 'emitter' | 'extra';
}

function extraPlaneHitTime(
  p: Vec3Tuple,
  v: Vec3Tuple,
  g: Vec3Tuple,
  remaining: number,
  extra: WorldVfxExtraPlane
): number {
  let minTime = VFX_PLANE_IMPACT_EPS;
  for (let retry = 0; retry < 2; retry++) {
    const hit = vfxPlaneImpactTime(
      dot3(extra.planeNormal, p),
      dot3(extra.planeNormal, v),
      dot3(extra.planeNormal, g),
      extra.planeY,
      remaining,
      minTime
    );
    if (hit < 0) {
      return -1;
    }
    const contact = snapToPlane(ballisticPosition(p, v, g, hit), extra.planeNormal, extra.planeY);
    const velAtHit = ballisticVelocity(v, g, hit);
    if (extraContactValid(extra, contact, velAtHit)) {
      return hit;
    }
    minTime = hit + VFX_PLANE_IMPACT_EPS;
  }
  return -1;
}

function nextPlaneHit(
  p: Vec3Tuple,
  v: Vec3Tuple,
  g: Vec3Tuple,
  remaining: number,
  emitterNormal: Vec3Tuple,
  emitterPlaneY: number,
  extraPlanes: readonly WorldVfxExtraPlane[]
): PlaneHit | null {
  const emitterHit = vfxPlaneImpactTime(
    dot3(emitterNormal, p),
    dot3(emitterNormal, v),
    dot3(emitterNormal, g),
    emitterPlaneY,
    remaining
  );
  let best: PlaneHit | null = emitterHit >= 0
    ? { t: emitterHit, normal: emitterNormal, planeY: emitterPlaneY, kind: 'emitter' }
    : null;

  const extraCount = Math.min(VFX_COLLISION_MAX_EXTRA_PLANES, extraPlanes.length);
  for (let i = 0; i < extraCount; i++) {
    const extra = extraPlanes[i];
    const hit = extraPlaneHitTime(p, v, g, remaining, extra);
    if (hit >= 0 && (best === null || hit < best.t)) {
      best = { t: hit, normal: extra.planeNormal, planeY: extra.planeY, kind: 'extra' };
    }
  }
  return best;
}

/**
 * Ballistic motion with plane kill / bounce. `world` and `none` skip the plane.
 *
 * @param random - Stable 0..1 per-particle value driving `restitutionVariance`.
 * @param extraPlanes - Finite world rectangles gathered at spawn. Ignored when empty.
 * @internal @derived
 */
export function evaluateVfxPlaneCollision(
  p0: Vec3Tuple,
  v0: Vec3Tuple,
  g: Vec3Tuple,
  age: number,
  collision: NormalizedVFXCollision,
  random: number = 0,
  extraPlanes: readonly WorldVfxExtraPlane[] = []
): VFXPlaneCollisionResult {
  if (!vfxCollisionGpuEnabled(collision) || age <= 0) {
    return {
      position: ballisticPosition(p0, v0, g, Math.max(0, age)),
      velocity: ballisticVelocity(v0, g, Math.max(0, age)),
      dead: false,
      firstImpactTime: -1,
      firstEmitterImpactTime: -1,
      firstExtraImpactTime: -1,
      bounceCount: 0,
    };
  }

  const { planeY, killOnCollide, maxBounces } = collision;
  const emitterNormal = collision.planeNormal;
  const restitution = vfxEffectiveRestitution(collision, random);
  const tangentScale = 1 - collision.friction;

  // Spawned under the emitter plane. Solving the quadratic from here would find the outward
  // crossing and launch the particle back out, so resolve the contact at t = 0.
  // Extra planes never use this rule — a drop born under a roof must still fall.
  if (dot3(emitterNormal, p0) - planeY < -VFX_PLANE_IMPACT_EPS) {
    if (killOnCollide) {
      return {
        position: [p0[0], p0[1], p0[2]],
        velocity: [v0[0], v0[1], v0[2]],
        dead: true,
        firstImpactTime: 0,
        firstEmitterImpactTime: 0,
        firstExtraImpactTime: -1,
        bounceCount: 0,
      };
    }
    const slideG = tangential(g, emitterNormal);
    const slideV = tangential(v0, emitterNormal, tangentScale);
    const rested = snapToPlane(
      ballisticPosition(snapToPlane(p0, emitterNormal, planeY), slideV, slideG, age),
      emitterNormal,
      planeY
    );
    return {
      position: rested,
      velocity: ballisticVelocity(slideV, slideG, age),
      dead: false,
      firstImpactTime: 0,
      firstEmitterImpactTime: 0,
      firstExtraImpactTime: -1,
      bounceCount: 1,
    };
  }

  const extras = extraPlanes.slice(0, VFX_COLLISION_MAX_EXTRA_PLANES).map(normalizeWorldVfxExtraPlane);
  let p: Vec3Tuple = [p0[0], p0[1], p0[2]];
  let v: Vec3Tuple = [v0[0], v0[1], v0[2]];
  let remaining = age;
  let bounceCount = 0;
  let firstImpactTime = -1;
  let firstEmitterImpactTime = -1;
  let firstExtraImpactTime = -1;

  for (let i = 0; i < VFX_COLLISION_MAX_BOUNCES + 1 && remaining > 0; i++) {
    const hit = nextPlaneHit(p, v, g, remaining, emitterNormal, planeY, extras);
    if (!hit) {
      p = ballisticPosition(p, v, g, remaining);
      v = ballisticVelocity(v, g, remaining);
      break;
    }

    const normal = hit.normal;
    p = snapToPlane(ballisticPosition(p, v, g, hit.t), normal, hit.planeY);
    v = ballisticVelocity(v, g, hit.t);
    remaining -= hit.t;
    const impactAge = age - remaining;
    if (firstImpactTime < 0) {
      firstImpactTime = impactAge;
    }
    if (hit.kind === 'emitter' && firstEmitterImpactTime < 0) {
      firstEmitterImpactTime = impactAge;
    }
    if (hit.kind === 'extra' && firstExtraImpactTime < 0) {
      firstExtraImpactTime = impactAge;
    }
    bounceCount += 1;

    const impactSpeed = dot3(normal, v);
    const slideV = tangential(v, normal, tangentScale);
    const slideG = tangential(g, normal);
    const stopBounce = restitution <= 0 || bounceCount > maxBounces;
    if (stopBounce) {
      if (killOnCollide) {
        return {
          position: p,
          velocity: v,
          dead: true,
          firstImpactTime,
          firstEmitterImpactTime,
          firstExtraImpactTime,
          bounceCount,
        };
      }
      p = snapToPlane(ballisticPosition(p, slideV, slideG, remaining), normal, hit.planeY);
      v = ballisticVelocity(slideV, slideG, remaining);
      remaining = 0;
      break;
    }

    const bounceSpeed = -impactSpeed * restitution;
    v = [
      slideV[0] + bounceSpeed * normal[0],
      slideV[1] + bounceSpeed * normal[1],
      slideV[2] + bounceSpeed * normal[2],
    ];
  }

  return {
    position: p,
    velocity: v,
    dead: false,
    firstImpactTime,
    firstEmitterImpactTime,
    firstExtraImpactTime,
    bounceCount,
  };
}

/** @internal @derived */
export const PLANE_COLLISION_GLSL = /* glsl */`
uniform sampler2D uExtraCollisionPlanes;
uniform vec2 uExtraCollisionAtlasSize;

// ShaderMaterial stays GLSL 1, so this is a nearest texel-center sample instead of texelFetch.
vec4 vfxFetchExtraPlaneTexel(int x, int extraRow) {
  vec2 uv = vec2(
    (float(x) + 0.5) / max(uExtraCollisionAtlasSize.x, 1.0),
    (float(extraRow) + 0.5) / max(uExtraCollisionAtlasSize.y, 1.0)
  );
  return texture2D(uExtraCollisionPlanes, uv);
}

float vfxPlaneImpactTime(float y0, float vy, float gy, float planeY, float maxTime, float minTime) {
  float c = y0 - planeY;
  if (abs(gy) < 0.00000001) {
    if (abs(vy) < 0.00000001) {
      return -1.0;
    }
    float t = -c / vy;
    return (t > minTime && t <= maxTime) ? t : -1.0;
  }
  float a = 0.5 * gy;
  float disc = vy * vy - 4.0 * a * c;
  if (disc < 0.0) {
    return -1.0;
  }
  float sqrtD = sqrt(disc);
  float inv2a = 1.0 / (2.0 * a);
  float t0 = (-vy - sqrtD) * inv2a;
  float t1 = (-vy + sqrtD) * inv2a;
  float best = -1.0;
  if (t0 > minTime && t0 <= maxTime) {
    best = t0;
  }
  if (t1 > minTime && t1 <= maxTime && (best < 0.0 || t1 < best)) {
    best = t1;
  }
  return best;
}

vec3 vfxPlaneSnap(vec3 point, vec3 planeNormal, float planeY) {
  return point - (dot(planeNormal, point) - planeY) * planeNormal;
}

vec3 vfxPlaneTangent(vec3 value, vec3 planeNormal, float tangentScale) {
  return (value - dot(planeNormal, value) * planeNormal) * tangentScale;
}

bool vfxExtraHitValid(
  vec3 contact,
  vec3 velAtHit,
  vec3 extraNormal,
  vec3 extraCenter,
  vec3 extraTangent,
  float halfW,
  float halfH,
  float twoSided
) {
  if (halfW <= 0.0 || halfH <= 0.0) {
    return false;
  }
  vec3 bitangent = cross(extraNormal, extraTangent);
  float bitLen = length(bitangent);
  if (bitLen < 0.000001) {
    return false;
  }
  bitangent /= bitLen;
  vec3 rel = contact - extraCenter;
  if (abs(dot(rel, extraTangent)) > halfW + 0.0001) {
    return false;
  }
  if (abs(dot(rel, bitangent)) > halfH + 0.0001) {
    return false;
  }
  if (twoSided < 0.5 && dot(extraNormal, velAtHit) >= -0.0001) {
    return false;
  }
  return true;
}

void vfxPickPlaneHit(
  vec3 pos,
  vec3 vel,
  vec3 g,
  float remaining,
  vec3 emitterNormal,
  float emitterPlaneY,
  float extraCount,
  int extraRow,
  out float bestHit,
  out vec3 bestNormal,
  out float bestPlaneY
) {
  bestHit = vfxPlaneImpactTime(
    dot(emitterNormal, pos),
    dot(emitterNormal, vel),
    dot(emitterNormal, g),
    emitterPlaneY,
    remaining,
    0.0001
  );
  bestNormal = emitterNormal;
  bestPlaneY = emitterPlaneY;
  int extraN = int(extraCount + 0.5);
  for (int p = 0; p < 4; p++) {
    if (p >= extraN) {
      break;
    }
    vec4 extraA = vfxFetchExtraPlaneTexel(p * 3, extraRow);
    vec4 extraB = vfxFetchExtraPlaneTexel(p * 3 + 1, extraRow);
    vec4 extraC = vfxFetchExtraPlaneTexel(p * 3 + 2, extraRow);
    vec3 extraNrm = extraA.xyz;
    float extraD = extraA.w;
    vec3 extraCenter = extraB.xyz;
    float extraHalfW = abs(extraB.w);
    float extraTwoSided = extraB.w < 0.0 ? 1.0 : 0.0;
    vec3 extraTangent = extraC.xyz;
    float extraHalfH = extraC.w;
    float extraT = vfxPlaneImpactTime(
      dot(extraNrm, pos),
      dot(extraNrm, vel),
      dot(extraNrm, g),
      extraD,
      remaining,
      0.0001
    );
    for (int retry = 0; retry < 2; retry++) {
      if (extraT < 0.0) {
        break;
      }
      vec3 contact = vfxPlaneSnap(pos + vel * extraT + 0.5 * g * extraT * extraT, extraNrm, extraD);
      vec3 velAtHit = vel + g * extraT;
      if (vfxExtraHitValid(
        contact,
        velAtHit,
        extraNrm,
        extraCenter,
        extraTangent,
        extraHalfW,
        extraHalfH,
        extraTwoSided
      )) {
        if (bestHit < 0.0 || extraT < bestHit) {
          bestHit = extraT;
          bestNormal = extraNrm;
          bestPlaneY = extraD;
        }
        break;
      }
      extraT = vfxPlaneImpactTime(
        dot(extraNrm, pos),
        dot(extraNrm, vel),
        dot(extraNrm, g),
        extraD,
        remaining,
        extraT + 0.0001
      );
    }
  }
}

// emitter planeNormal must be unit length; normalizeVFXCollision does that before upload.
void vfxCollidePlane(
  vec3 p0,
  vec3 v0,
  vec3 g,
  float age,
  vec3 planeNormal,
  float planeY,
  float restitution,
  float friction,
  float killOnCollide,
  float maxBounces,
  float extraCount,
  int extraRow,
  inout vec3 pos,
  inout vec3 vel,
  inout float dead
) {
  pos = p0;
  vel = v0;
  dead = 0.0;
  if (age <= 0.0) {
    return;
  }
  float tangentScale = 1.0 - clamp(friction, 0.0, 1.0);
  // Spawned under the emitter plane: resolve the contact at t = 0 instead of letting the
  // quadratic find the outward crossing and launch the particle back out.
  if (dot(planeNormal, p0) - planeY < -0.0001) {
    if (killOnCollide > 0.5) {
      dead = 1.0;
      return;
    }
    vec3 slideG = vfxPlaneTangent(g, planeNormal, 1.0);
    vec3 slideV = vfxPlaneTangent(v0, planeNormal, tangentScale);
    vec3 rested = vfxPlaneSnap(p0, planeNormal, planeY) + slideV * age + 0.5 * slideG * age * age;
    pos = vfxPlaneSnap(rested, planeNormal, planeY);
    vel = slideV + slideG * age;
    return;
  }

  float remaining = age;
  float bounceCount = 0.0;
  for (int i = 0; i < 9; i++) {
    if (remaining <= 0.0) {
      break;
    }
    float hit = -1.0;
    vec3 hitNormal = planeNormal;
    float hitPlaneY = planeY;
    vfxPickPlaneHit(
      pos,
      vel,
      g,
      remaining,
      planeNormal,
      planeY,
      extraCount,
      extraRow,
      hit,
      hitNormal,
      hitPlaneY
    );
    if (hit < 0.0) {
      pos += vel * remaining + 0.5 * g * remaining * remaining;
      vel += g * remaining;
      break;
    }
    pos = vfxPlaneSnap(pos + vel * hit + 0.5 * g * hit * hit, hitNormal, hitPlaneY);
    vel += g * hit;
    remaining -= hit;
    bounceCount += 1.0;
    float impactSpeed = dot(hitNormal, vel);
    vec3 slideV = vfxPlaneTangent(vel, hitNormal, tangentScale);
    vec3 slideG = vfxPlaneTangent(g, hitNormal, 1.0);
    bool stopBounce = restitution <= 0.0 || bounceCount > maxBounces;
    if (stopBounce) {
      if (killOnCollide > 0.5) {
        dead = 1.0;
        break;
      }
      pos = vfxPlaneSnap(pos + slideV * remaining + 0.5 * slideG * remaining * remaining, hitNormal, hitPlaneY);
      vel = slideV + slideG * remaining;
      remaining = 0.0;
      break;
    }
    vel = slideV - hitNormal * (impactSpeed * restitution);
  }
}
`;

/** Gravity/velocity magnitude under which the quadratic degenerates to linear motion. */
const VFX_COLLISION_ZERO_EPS = 1e-8;

/** One call site yields position, velocity and dead without re-running the solver. */
const VFXPlaneCollisionStruct = TSL.struct({
  position: 'vec3',
  velocity: 'vec3',
  dead: 'float',
}, 'VFXPlaneCollision');

/** TSL twin of {@link PLANE_COLLISION_GLSL} `vfxPlaneImpactTime`. */
const tslPlaneImpactTime = TSL.Fn(([y0, vy, gy, planeY, maxTime, minTime]: [
  FloatNode, FloatNode, FloatNode, FloatNode, FloatNode, FloatNode,
]) => {
  const hit = TSL.float(-1.0).toVar();
  const c = y0.sub(planeY).toVar();
  const minT = minTime.max(VFX_PLANE_IMPACT_EPS).toVar();

  TSL.If(gy.abs().lessThan(VFX_COLLISION_ZERO_EPS), () => {
    TSL.If(vy.abs().greaterThanEqual(VFX_COLLISION_ZERO_EPS), () => {
      const t = c.negate().div(vy).toVar();
      TSL.If(t.greaterThan(minT).and(t.lessThanEqual(maxTime)), () => {
        hit.assign(t);
      });
    });
  }).Else(() => {
    const a = gy.mul(0.5).toVar();
    const disc = vy.mul(vy).sub(a.mul(4.0).mul(c)).toVar();
    TSL.If(disc.greaterThanEqual(0.0), () => {
      const sqrtD = disc.sqrt().toVar();
      const inv2a = TSL.float(1.0).div(a.mul(2.0)).toVar();
      const t0 = vy.negate().sub(sqrtD).mul(inv2a).toVar();
      const t1 = vy.negate().add(sqrtD).mul(inv2a).toVar();
      TSL.If(t0.greaterThan(minT).and(t0.lessThanEqual(maxTime)), () => {
        hit.assign(t0);
      });
      TSL.If(
        t1.greaterThan(minT)
          .and(t1.lessThanEqual(maxTime))
          .and(hit.lessThan(0.0).or(t1.lessThan(hit))),
        () => {
          hit.assign(t1);
        }
      );
    });
  });

  return hit;
});

/**
 * TSL twin of {@link PLANE_COLLISION_GLSL} `vfxCollidePlane`.
 *
 * @remarks
 * Uses `Loop`/`If`/`Break` so the generated shader keeps the same control flow as the
 * GLSL and CPU solvers. An earlier revision emulated the loop with immutable `select`
 * chains packed into a `mat3`, which unrolled to nine masked iterations per stage and
 * did not resolve impacts on the WebGPU backend.
 */
const tslPlaneCollision = TSL.Fn(([
  p0, v0, g, age, planeNormal, planeY, restitution, friction, killOnCollide, maxBounces,
  extraCount, e0a, e0b, e0c, e1a, e1b, e1c, e2a, e2b, e2c, e3a, e3b, e3c,
]: [
  Vec3Node, Vec3Node, Vec3Node, FloatNode, Vec3Node,
  FloatNode, FloatNode, FloatNode, FloatNode, FloatNode,
  FloatNode,
  Vec4Node, Vec4Node, Vec4Node, Vec4Node, Vec4Node, Vec4Node,
  Vec4Node, Vec4Node, Vec4Node, Vec4Node, Vec4Node, Vec4Node,
]) => {
  const pos = TSL.vec3(p0).toVar();
  const vel = TSL.vec3(v0).toVar();
  const dead = TSL.float(0.0).toVar();
  const remaining = TSL.float(age).max(0.0).toVar();
  const bounceCount = TSL.float(0.0).toVar();
  const emitterNormal = TSL.vec3(planeNormal).toVar();
  const tangentScale = TSL.float(1.0).sub(friction.clamp(0.0, 1.0)).toVar();

  TSL.If(
    remaining.greaterThan(0.0).and(TSL.dot(emitterNormal, p0).sub(planeY).lessThan(-VFX_PLANE_IMPACT_EPS)),
    () => {
      TSL.If(killOnCollide.greaterThan(0.5), () => {
        dead.assign(1.0);
      }).Else(() => {
        const slideG = g.sub(emitterNormal.mul(TSL.dot(emitterNormal, g))).toVar();
        const slideV = v0.sub(emitterNormal.mul(TSL.dot(emitterNormal, v0))).mul(tangentScale).toVar();
        const rested = pos
          .sub(emitterNormal.mul(TSL.dot(emitterNormal, pos).sub(planeY)))
          .add(slideV.mul(remaining))
          .add(slideG.mul(0.5).mul(remaining).mul(remaining))
          .toVar();
        pos.assign(rested.sub(emitterNormal.mul(TSL.dot(emitterNormal, rested).sub(planeY))));
        vel.assign(slideV.add(slideG.mul(remaining)));
      });
      remaining.assign(0.0);
    }
  );

  TSL.Loop(VFX_COLLISION_MAX_BOUNCES + 1, () => {
    TSL.If(remaining.lessThanEqual(0.0), () => {
      TSL.Break();
    });

    const bestHit = tslPlaneImpactTime(
      TSL.dot(emitterNormal, pos),
      TSL.dot(emitterNormal, vel),
      TSL.dot(emitterNormal, g),
      planeY,
      remaining,
      TSL.float(VFX_PLANE_IMPACT_EPS)
    ).toVar();
    const hitNormal = TSL.vec3(emitterNormal).toVar();
    const hitPlaneY = TSL.float(planeY).toVar();

    const extraIndex = TSL.float(0.0).toVar();
    TSL.Loop(VFX_COLLISION_MAX_EXTRA_PLANES, () => {
      TSL.If(extraIndex.lessThan(extraCount), () => {
        const extraA = TSL.vec4(e0a).toVar();
        const extraB = TSL.vec4(e0b).toVar();
        const extraC = TSL.vec4(e0c).toVar();
        TSL.If(extraIndex.greaterThan(0.5).and(extraIndex.lessThan(1.5)), () => {
          extraA.assign(e1a);
          extraB.assign(e1b);
          extraC.assign(e1c);
        }).ElseIf(extraIndex.greaterThan(1.5).and(extraIndex.lessThan(2.5)), () => {
          extraA.assign(e2a);
          extraB.assign(e2b);
          extraC.assign(e2c);
        }).ElseIf(extraIndex.greaterThan(2.5), () => {
          extraA.assign(e3a);
          extraB.assign(e3b);
          extraC.assign(e3c);
        });
        const extraNrm = extraA.xyz.toVar();
        const extraD = extraA.w.toVar();
        const extraCenter = extraB.xyz.toVar();
        const extraHalfW = extraB.w.abs().toVar();
        const extraTwoSided = TSL.select(extraB.w.lessThan(0.0), TSL.float(1.0), TSL.float(0.0)).toVar();
        const extraTangent = extraC.xyz.toVar();
        const extraHalfH = extraC.w.toVar();
        const extraMinT = TSL.float(VFX_PLANE_IMPACT_EPS).toVar();
        const extraT = TSL.float(-1.0).toVar();
        TSL.Loop(2, () => {
          extraT.assign(tslPlaneImpactTime(
            TSL.dot(extraNrm, pos),
            TSL.dot(extraNrm, vel),
            TSL.dot(extraNrm, g),
            extraD,
            remaining,
            extraMinT
          ));
          TSL.If(extraT.lessThan(0.0), () => {
            TSL.Break();
          });
          const contact = pos
            .add(vel.mul(extraT))
            .add(g.mul(0.5).mul(extraT).mul(extraT))
            .sub(extraNrm.mul(TSL.dot(extraNrm, pos.add(vel.mul(extraT)).add(g.mul(0.5).mul(extraT).mul(extraT))).sub(extraD)))
            .toVar();
          const velAtHit = vel.add(g.mul(extraT)).toVar();
          const bitangent = TSL.cross(extraNrm, extraTangent).toVar();
          const bitLen = bitangent.length().toVar();
          const rel = contact.sub(extraCenter).toVar();
          const inBounds = extraHalfW.greaterThan(0.0)
            .and(extraHalfH.greaterThan(0.0))
            .and(bitLen.greaterThan(1e-6))
            .and(TSL.dot(rel, extraTangent).abs().lessThanEqual(extraHalfW.add(VFX_PLANE_IMPACT_EPS)))
            .and(TSL.dot(rel, bitangent.div(bitLen.max(1e-6))).abs().lessThanEqual(extraHalfH.add(VFX_PLANE_IMPACT_EPS)));
          const frontHit = extraTwoSided.greaterThan(0.5)
            .or(TSL.dot(extraNrm, velAtHit).lessThan(-VFX_PLANE_IMPACT_EPS));
          TSL.If(inBounds.and(frontHit), () => {
            TSL.If(bestHit.lessThan(0.0).or(extraT.lessThan(bestHit)), () => {
              bestHit.assign(extraT);
              hitNormal.assign(extraNrm);
              hitPlaneY.assign(extraD);
            });
            TSL.Break();
          });
          extraMinT.assign(extraT.add(VFX_PLANE_IMPACT_EPS));
        });
      });
      extraIndex.addAssign(1.0);
    });

    TSL.If(bestHit.lessThan(0.0), () => {
      pos.addAssign(vel.mul(remaining).add(g.mul(0.5).mul(remaining).mul(remaining)));
      vel.addAssign(g.mul(remaining));
      remaining.assign(0.0);
      TSL.Break();
    });

    pos.addAssign(vel.mul(bestHit).add(g.mul(0.5).mul(bestHit).mul(bestHit)));
    pos.subAssign(hitNormal.mul(TSL.dot(hitNormal, pos).sub(hitPlaneY)));
    vel.addAssign(g.mul(bestHit));
    remaining.subAssign(bestHit);
    bounceCount.addAssign(1.0);

    const impactSpeed = TSL.dot(hitNormal, vel).toVar();
    const slideV = vel.sub(hitNormal.mul(impactSpeed)).mul(tangentScale).toVar();
    const slideG = g.sub(hitNormal.mul(TSL.dot(hitNormal, g))).toVar();

    TSL.If(restitution.lessThanEqual(0.0).or(bounceCount.greaterThan(maxBounces)), () => {
      TSL.If(killOnCollide.greaterThan(0.5), () => {
        dead.assign(1.0);
      }).Else(() => {
        pos.addAssign(slideV.mul(remaining).add(slideG.mul(0.5).mul(remaining).mul(remaining)));
        pos.subAssign(hitNormal.mul(TSL.dot(hitNormal, pos).sub(hitPlaneY)));
        vel.assign(slideV.add(slideG.mul(remaining)));
      });
      remaining.assign(0.0);
      TSL.Break();
    });

    vel.assign(slideV.sub(hitNormal.mul(impactSpeed.mul(restitution))));
  });

  return VFXPlaneCollisionStruct(pos, vel, dead);
});

/**
 * Ballistic position/velocity with plane kill or bounce, evaluated once per vertex.
 *
 * @gotcha The plane normal must already be unit length (use `normalizeVFXCollision`); a raw one skews every impact.
 * @param planeNormal - Unit normal; {@link normalizeVFXCollision} handles that before upload.
 * @param restitution - Already scaled by any per-particle `restitutionVariance`.
 * @param extraCount - How many extra rectangles to consider (0-4).
 * @param extraPlanes - Atlas texels for up to four rectangles, three vec4s each.
 * @internal @derived
 */
export function tslCollidePlane(
  p0: Vec3Node,
  v0: Vec3Node,
  g: Vec3Node,
  age: FloatNode,
  planeNormal: Vec3Node,
  planeY: FloatNode,
  restitution: FloatNode,
  friction: FloatNode,
  killOnCollide: FloatNode,
  maxBounces: FloatNode,
  extraCount: FloatNode = TSL.float(0),
  extraPlanes: readonly Vec4Node[] = []
): { position: Vec3Node; velocity: Vec3Node; dead: FloatNode } {
  const zero = TSL.vec4(0, 0, 0, 0);
  const planes = [...extraPlanes];
  while (planes.length < 12) {
    planes.push(zero);
  }
  const result = tslPlaneCollision(
    p0,
    v0,
    g,
    age,
    planeNormal,
    planeY,
    restitution,
    friction,
    killOnCollide,
    maxBounces,
    extraCount,
    planes[0],
    planes[1],
    planes[2],
    planes[3],
    planes[4],
    planes[5],
    planes[6],
    planes[7],
    planes[8],
    planes[9],
    planes[10],
    planes[11]
  );

  return {
    position: result.get('position') as Vec3Node,
    velocity: result.get('velocity') as Vec3Node,
    dead: result.get('dead') as FloatNode,
  };
}
