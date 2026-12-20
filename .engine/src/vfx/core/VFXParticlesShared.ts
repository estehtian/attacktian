/**
 * Abstract base of the WebGL and WebGPU particle pools: owns the instanced mesh, the per-instance attribute ring
 * buffer, the collision-plane atlas and settings normalisation. Subclasses only supply the material.
 *
 * @gotcha Particle positions are world-space: keep the mesh at the world origin with an identity transform.
 * @gotcha The pool registers under its name in `vfxStore`; a duplicate name is ignored with a warning, so emitters
 * never reach the second pool.
 * @gotcha Slots are overwritten in ring order: spawning past the particle count silently replaces the oldest live
 * particles.
 * @see VFXParticlesCore - the public facade that picks the backend; construct that instead of a subclass.
 *
 * @remarks
 * Per-instance data lives in one interleaved buffer (`INSTANCE_STRIDE` floats per slot); the instance matrices stay
 * identity. Changing render mode, fog, lit/unlit, softness, collision on/off, premultiplied alpha or shading hooks in
 * `updateSettings` rebuilds the material; other settings only update uniforms. `resolveVFXParticlesBackend` picks the
 * backend: explicit option, renderer type, then the global `__GENESYS_VFX_PARTICLES_BACKEND__`, then WebGPU.
 *
 * @module
 */

import * as THREE from 'three';

import { resolveColorRamp } from '../colorRamp.js';
import {
  createVfxExtraPlaneAtlas,
  DEFAULT_VFX_COLLISION,
  normalizeVFXCollision,
  vfxCollisionGpuEnabled,
  worldVfxCollisionPlane,
  writeVfxExtraPlaneAtlasRow,
} from '../planeCollision.js';
import { AppearanceMode, RenderModeEnum, SpriteSheetMode } from '../types.js';
import { vfxStore } from '../VFXStore.js';

import type { NormalizedVFXCollision, WorldVfxExtraPlane } from '../planeCollision.js';
import type { VFXParticlesSettings, VFXRampStop } from '../types.js';

/** @public @derived reachable */
export interface EmitCallbackSettings {
  position: [number, number, number];
  direction: [number, number, number];
  scale: [number, number, number];
  rotation: [number, number, number];
  rotationSpeed: [number, number, number];
  lifetime: [number, number];
  colorStart: string;
  colorEnd: string;
  speed: [number];
  /** Emitter world origin at spawn; used to place the authored collision plane. */
  emitterPosition?: [number, number, number];
  /** Emitter world rotation `xyzw` at spawn. Identity keeps the authored plane normal. */
  emitterQuaternion?: [number, number, number, number];
  /** Finite extra rectangles gathered once per emit batch and baked per instance. */
  extraPlanes?: readonly WorldVfxExtraPlane[];
}

/** @public @derived reachable */
export type EmitCallbackSettingsFn = () => EmitCallbackSettings;

/** @public @derived reachable */
export type VFXParticlesBackend = 'webgl' | 'webgpu';

/** @public @derived reachable */
export interface VFXParticlesConstructorOptions {
  backend?: VFXParticlesBackend;
  renderer?: unknown;
}

declare global {
  var __GENESYS_VFX_PARTICLES_BACKEND__: VFXParticlesBackend | undefined;
}

/** @internal @derived */
export interface VFXParticlesImplementation {
  dispose(): void;
  getMesh(): THREE.InstancedMesh;
  update(time?: number): void;
  updateSettings(settings: VFXParticlesSettings): void;
  resetParticles(): void;
}

/** @internal @derived */
export type NormalizedVFXParticlesSettings =
  Omit<Required<VFXParticlesSettings>, 'appearance' | 'blendingMode' | 'shadingHooks' | 'spriteSheetMode' | 'name' | 'colorRamp' | 'collision'> & {
    appearance: AppearanceMode;
    blendingMode: THREE.Blending;
    premultipliedAlpha: boolean;
    shadingHooks: NonNullable<VFXParticlesSettings['shadingHooks']>;
    spriteSheetMode: SpriteSheetMode;
    colorRamp: VFXRampStop[];
    collision: NormalizedVFXCollision;
  };

const tmpRotationEuler = new THREE.Euler();
const tmpColor = new THREE.Color();
const tmpIdentity = new THREE.Matrix4().identity();

type WebGpuQueue = {
  onSubmittedWorkDone?: () => Promise<void>;
};

function getRendererGpuQueue(renderer: unknown): WebGpuQueue | undefined {
  if (!renderer || typeof renderer !== 'object') {
    return undefined;
  }

  const candidate = renderer as {
    asWebGPU?: () => unknown;
    backend?: { device?: { queue?: WebGpuQueue } };
  };
  const native = typeof candidate.asWebGPU === 'function' ? candidate.asWebGPU() : candidate;
  if (!native || typeof native !== 'object') {
    return undefined;
  }

  return (native as { backend?: { device?: { queue?: WebGpuQueue } } }).backend?.device?.queue;
}

/**
 * WebGPU command buffers keep geometry/material GPU buffers alive until Queue.submit
 * of the current (or previous) frame finishes. Destroying them in the same React
 * commit as a render-mode remount causes `Buffer used in submit while destroyed`.
 */
function scheduleVfxGpuResourceDispose(dispose: () => void, renderer?: unknown): void {
  const runAfterFrame = (callback: () => void): void => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(callback);
      return;
    }
    callback();
  };

  runAfterFrame(() => {
    const queue = getRendererGpuQueue(renderer);
    const drain = queue?.onSubmittedWorkDone;
    if (typeof drain === 'function') {
      void drain.call(queue).then(dispose).catch(() => dispose());
      return;
    }
    runAfterFrame(dispose);
  });
}

function blendingRequiresMaterialPremultipliedAlpha(blending: THREE.Blending): boolean {
  return blending === THREE.MultiplyBlending || blending === THREE.SubtractiveBlending;
}

function resolveBlendingMode(
  blendingMode: VFXParticlesSettings['blendingMode'] | THREE.Blending | undefined,
  fallback: THREE.Blending
): { blending: THREE.Blending; premultipliedAlpha: boolean } {
  if (typeof blendingMode === 'number') {
    return {
      blending: blendingMode,
      premultipliedAlpha: blendingMode === THREE.CustomBlending,
    };
  }

  if (blendingMode === 'normal') return { blending: THREE.NormalBlending, premultipliedAlpha: false };
  if (blendingMode === 'additive') return { blending: THREE.AdditiveBlending, premultipliedAlpha: false };
  if (blendingMode === 'subtractive') return { blending: THREE.SubtractiveBlending, premultipliedAlpha: false };
  if (blendingMode === 'multiply') return { blending: THREE.MultiplyBlending, premultipliedAlpha: false };
  if (blendingMode === 'premultiplied') return { blending: THREE.CustomBlending, premultipliedAlpha: true };

  return { blending: fallback, premultipliedAlpha: false };
}

/**
 * Apply VFX blend equation and Three.js `material.premultipliedAlpha` (required for multiply/subtractive on WebGPU).
 *
 * @internal @derived
 */
export function applyVfxParticleBlending(
  material: THREE.Material,
  settings: Pick<NormalizedVFXParticlesSettings, 'blendingMode' | 'premultipliedAlpha'>
): void {
  if (settings.premultipliedAlpha) {
    material.blending = THREE.CustomBlending;
    material.blendEquation = THREE.AddEquation;
    material.blendSrc = THREE.OneFactor;
    material.blendDst = THREE.OneMinusSrcAlphaFactor;
    material.blendSrcAlpha = THREE.OneFactor;
    material.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
    material.premultipliedAlpha = true;
    return;
  }

  material.blending = settings.blendingMode;
  material.premultipliedAlpha = blendingRequiresMaterialPremultipliedAlpha(settings.blendingMode);
}

/** @internal @derived */
export function isFacingBillboard(renderMode: string | undefined): boolean {
  return renderMode === RenderModeEnum.Billboard || renderMode === RenderModeEnum.ZBillboard;
}

function resolveAppearance(
  appearance: VFXParticlesSettings['appearance'] | AppearanceMode | number | undefined,
  fallback: AppearanceMode
): AppearanceMode {
  if (typeof appearance === 'number') {
    return appearance === AppearanceMode.Circular ? AppearanceMode.Circular : AppearanceMode.Square;
  }

  if (appearance === 'circular') {
    return AppearanceMode.Circular;
  }

  if (appearance === 'square') {
    return AppearanceMode.Square;
  }

  return fallback;
}

function resolveSpriteSheetMode(
  mode: VFXParticlesSettings['spriteSheetMode'] | SpriteSheetMode | number | undefined,
  fallback: SpriteSheetMode
): SpriteSheetMode {
  if (typeof mode === 'number') {
    return mode === SpriteSheetMode.Fps ? SpriteSheetMode.Fps : SpriteSheetMode.Lifetime;
  }

  if (mode === 'fps') {
    return SpriteSheetMode.Fps;
  }

  if (mode === 'lifetime') {
    return SpriteSheetMode.Lifetime;
  }

  return fallback;
}

function haveShadingHooksChanged(
  prev: NormalizedVFXParticlesSettings['shadingHooks'],
  next: NormalizedVFXParticlesSettings['shadingHooks']
): boolean {
  return prev.customUniforms !== next.customUniforms ||
    prev.customVaryings !== next.customVaryings ||
    prev.vertexBeforeMain !== next.vertexBeforeMain ||
    prev.vertexBeforeOutput !== next.vertexBeforeOutput ||
    prev.fragmentBeforeMain !== next.fragmentBeforeMain ||
    prev.fragmentBeforeOutput !== next.fragmentBeforeOutput;
}

/** @internal @derived */
export function resolveVFXParticlesBackend(
  options: VFXParticlesConstructorOptions = {}
): VFXParticlesBackend {
  if (options.backend) {
    return options.backend;
  }

  const renderer = options.renderer as {
    isWebGLRenderer?: boolean;
    isWebGPURenderer?: boolean;
  } | undefined;

  if (renderer?.isWebGPURenderer === true) {
    return 'webgpu';
  }

  if (renderer?.isWebGLRenderer === true) {
    return 'webgl';
  }

  if (globalThis.__GENESYS_VFX_PARTICLES_BACKEND__) {
    return globalThis.__GENESYS_VFX_PARTICLES_BACKEND__;
  }

  return 'webgpu';
}

/** @internal @derived */
export function normalizeVFXParticlesSettings(
  settings: VFXParticlesSettings = {},
  current?: NormalizedVFXParticlesSettings
): NormalizedVFXParticlesSettings {
  const blending = resolveBlendingMode(
    settings.blendingMode,
    current?.blendingMode ?? THREE.AdditiveBlending
  );
  const colorRamp = settings.colorRamp ?? current?.colorRamp ?? resolveColorRamp(undefined);

  return {
    nbParticles: settings.nbParticles ?? current?.nbParticles ?? 1000,
    intensity: settings.intensity ?? current?.intensity ?? 1,
    renderMode: settings.renderMode ?? current?.renderMode ?? RenderModeEnum.Mesh,
    stretchScale: settings.stretchScale ?? current?.stretchScale ?? 1.0,
    sortingOffset: settings.sortingOffset ?? current?.sortingOffset ?? 0,
    fadeSize: settings.fadeSize ?? current?.fadeSize ?? [0.1, 0.9],
    fadeAlpha: settings.fadeAlpha ?? current?.fadeAlpha ?? [0, 1.0],
    gravity: settings.gravity ?? current?.gravity ?? [0, 0, 0],
    collision: settings.collision !== undefined
      ? normalizeVFXCollision(settings.collision)
      : (current?.collision ?? { ...DEFAULT_VFX_COLLISION }),
    appearance: resolveAppearance(settings.appearance, current?.appearance ?? AppearanceMode.Square),
    easeFunction: settings.easeFunction ?? current?.easeFunction ?? 'easeLinear',
    blendingMode: blending.blending,
    premultipliedAlpha: settings.blendingMode !== undefined
      ? blending.premultipliedAlpha
      : (current?.premultipliedAlpha ?? false),
    shadingHooks: settings.shadingHooks ?? current?.shadingHooks ?? {},
    side: settings.side ?? current?.side ?? THREE.FrontSide,
    depthTest: settings.depthTest ?? current?.depthTest ?? true,
    fog: settings.fog ?? current?.fog ?? true,
    unlit: settings.unlit ?? current?.unlit ?? true,
    softness: Math.max(0, settings.softness ?? current?.softness ?? 0),
    opacity: Math.min(1, Math.max(0, settings.opacity ?? current?.opacity ?? 1)),
    alphaMapPath: settings.alphaMapPath ?? current?.alphaMapPath ?? '',
    geometryPath: settings.geometryPath ?? current?.geometryPath ?? '',
    spriteSheetColumns: settings.spriteSheetColumns ?? current?.spriteSheetColumns ?? 1,
    spriteSheetRows: settings.spriteSheetRows ?? current?.spriteSheetRows ?? 1,
    spriteSheetMode: resolveSpriteSheetMode(
      settings.spriteSheetMode,
      current?.spriteSheetMode ?? SpriteSheetMode.Lifetime
    ),
    spriteSheetCycles: settings.spriteSheetCycles ?? current?.spriteSheetCycles ?? 1,
    spriteSheetFps: settings.spriteSheetFps ?? current?.spriteSheetFps ?? 30,
    spriteSheetRandomStart: settings.spriteSheetRandomStart ?? current?.spriteSheetRandomStart ?? false,
    spriteSheetStartFrame: settings.spriteSheetStartFrame ?? current?.spriteSheetStartFrame ?? 0,
    spriteSheetEndFrame: settings.spriteSheetEndFrame ?? current?.spriteSheetEndFrame ?? -1,
    colorRamp,
  };
}

/** @internal */
export abstract class VFXParticlesShared<TMaterial extends THREE.Material>
implements VFXParticlesImplementation {
  protected static readonly INSTANCE_STRIDE = 32;
  protected static readonly OFFSETS = {
    color: 0,
    colorEnd: 3,
    direction: 6,
    lifetime: 9,
    speed: 11,
    rotationSpeed: 12,
    position: 15,
    scale: 18,
    rotation: 21,
    collisionPlane: 24,
    extraPlaneCount: 28,
  } as const;

  protected readonly alphaMap?: THREE.Texture;
  protected readonly extraCollisionTexture: THREE.DataTexture;
  protected readonly extraCollisionData: Float32Array;
  protected readonly interleavedInstanceData: Float32Array;
  protected readonly mesh: THREE.InstancedMesh;
  protected readonly name: string;
  protected readonly startTimeSeconds: number;
  protected readonly store: ReturnType<typeof vfxStore.getState>;
  private readonly gpuRenderer: unknown;
  protected material: TMaterial;
  protected settings: NormalizedVFXParticlesSettings;
  protected cursor: number = 0;
  protected lastCursor: number = 0;
  protected needsUpdate: boolean = false;

  constructor(
    name: string,
    settings: VFXParticlesSettings = {},
    store?: ReturnType<typeof vfxStore.getState>,
    alphaMap?: THREE.Texture,
    geometry?: THREE.BufferGeometry,
    options?: VFXParticlesConstructorOptions,
  ) {
    this.name = name;
    this.alphaMap = alphaMap;
    this.store = store ?? vfxStore.getState();
    this.gpuRenderer = options?.renderer;
    this.startTimeSeconds = performance.now() * 0.001;
    this.settings = normalizeVFXParticlesSettings(settings);
    const extraAtlas = createVfxExtraPlaneAtlas(this.settings.nbParticles);
    this.extraCollisionTexture = extraAtlas.texture;
    this.extraCollisionData = extraAtlas.data;

    // Clone caller geometry so instance attributes and dispose never touch a shared GLTF buffer.
    const defaultGeometry = geometry ? geometry.clone() : new THREE.PlaneGeometry(0.5, 0.5);
    this.interleavedInstanceData = new Float32Array(
      this.settings.nbParticles * VFXParticlesShared.INSTANCE_STRIDE
    );
    this.material = this.createMaterial();
    this.applyCommonMaterialSettings(this.material);

    this.mesh = new THREE.InstancedMesh(
      defaultGeometry,
      this.material,
      this.settings.nbParticles
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = this.settings.sortingOffset;

    this.setupAttributes();
    this.store.registerEmitter(name, this.emit.bind(this));
  }

  protected abstract createMaterial(): TMaterial;

  protected abstract updateMaterialUniforms(elapsedTime: number): void;

  protected applyCommonMaterialSettings(material: THREE.Material): void {
    material.transparent = true;
    material.depthWrite = false;
    material.side = this.settings.side;
    material.depthTest = this.settings.depthTest;
    if ((material as THREE.ShaderMaterial).isShaderMaterial === true) {
      (material as THREE.ShaderMaterial).fog = this.settings.fog;
    }

    applyVfxParticleBlending(material, this.settings);

    material.needsUpdate = true;
    if (this.mesh) {
      this.mesh.renderOrder = this.settings.sortingOffset;
    }
  }

  protected recreateMaterial(): void {
    const previousMaterial = this.material;
    this.material = this.createMaterial();
    this.applyCommonMaterialSettings(this.material);
    this.mesh.material = this.material;
    scheduleVfxGpuResourceDispose(() => {
      previousMaterial.dispose();
    }, this.gpuRenderer);
  }

  private setupAttributes(): void {
    const geometry = this.mesh.geometry;
    const interleaved = new THREE.InstancedInterleavedBuffer(
      this.interleavedInstanceData,
      VFXParticlesShared.INSTANCE_STRIDE
    );
    interleaved.setUsage(THREE.DynamicDrawUsage);

    geometry.setAttribute(
      'instanceColor',
      new THREE.InterleavedBufferAttribute(interleaved, 3, VFXParticlesShared.OFFSETS.color)
    );
    geometry.setAttribute(
      'instanceColorEnd',
      new THREE.InterleavedBufferAttribute(interleaved, 3, VFXParticlesShared.OFFSETS.colorEnd)
    );
    geometry.setAttribute(
      'instanceDirection',
      new THREE.InterleavedBufferAttribute(interleaved, 3, VFXParticlesShared.OFFSETS.direction)
    );
    geometry.setAttribute(
      'instanceLifetime',
      new THREE.InterleavedBufferAttribute(interleaved, 2, VFXParticlesShared.OFFSETS.lifetime)
    );
    geometry.setAttribute(
      'instanceSpeed',
      new THREE.InterleavedBufferAttribute(interleaved, 1, VFXParticlesShared.OFFSETS.speed)
    );
    geometry.setAttribute(
      'instanceRotationSpeed',
      new THREE.InterleavedBufferAttribute(interleaved, 3, VFXParticlesShared.OFFSETS.rotationSpeed)
    );
    geometry.setAttribute(
      'instancePosition',
      new THREE.InterleavedBufferAttribute(interleaved, 3, VFXParticlesShared.OFFSETS.position)
    );
    geometry.setAttribute(
      'instanceScale',
      new THREE.InterleavedBufferAttribute(interleaved, 3, VFXParticlesShared.OFFSETS.scale)
    );
    geometry.setAttribute(
      'instanceRotation',
      new THREE.InterleavedBufferAttribute(interleaved, 3, VFXParticlesShared.OFFSETS.rotation)
    );
    geometry.setAttribute(
      'instanceCollisionPlane',
      new THREE.InterleavedBufferAttribute(interleaved, 4, VFXParticlesShared.OFFSETS.collisionPlane)
    );
    geometry.setAttribute(
      'instanceExtraPlaneCount',
      new THREE.InterleavedBufferAttribute(interleaved, 1, VFXParticlesShared.OFFSETS.extraPlaneCount)
    );
  }

  private emit(count: number, setup: EmitCallbackSettingsFn): void {
    const instanceColor = this.mesh.geometry.getAttribute('instanceColor') as THREE.InterleavedBufferAttribute;
    const instanceColorEnd = this.mesh.geometry.getAttribute('instanceColorEnd') as THREE.InterleavedBufferAttribute;
    const instanceDirection = this.mesh.geometry.getAttribute('instanceDirection') as THREE.InterleavedBufferAttribute;
    const instanceLifetime = this.mesh.geometry.getAttribute('instanceLifetime') as THREE.InterleavedBufferAttribute;
    const instanceSpeed = this.mesh.geometry.getAttribute('instanceSpeed') as THREE.InterleavedBufferAttribute;
    const instanceRotationSpeed = this.mesh.geometry.getAttribute('instanceRotationSpeed') as THREE.InterleavedBufferAttribute;
    const instancePosition = this.mesh.geometry.getAttribute('instancePosition') as THREE.InterleavedBufferAttribute;
    const instanceScale = this.mesh.geometry.getAttribute('instanceScale') as THREE.InterleavedBufferAttribute;
    const instanceRotation = this.mesh.geometry.getAttribute('instanceRotation') as THREE.InterleavedBufferAttribute;
    const instanceCollisionPlane = this.mesh.geometry.getAttribute('instanceCollisionPlane') as THREE.InterleavedBufferAttribute;
    const instanceExtraPlaneCount = this.mesh.geometry.getAttribute('instanceExtraPlaneCount') as THREE.InterleavedBufferAttribute;

    for (let i = 0; i < count; i++) {
      if (this.cursor >= this.settings.nbParticles) {
        this.cursor = 0;
      }

      const {
        scale,
        rotation,
        rotationSpeed,
        position,
        direction,
        lifetime,
        colorStart,
        colorEnd,
        speed,
        emitterPosition,
        emitterQuaternion,
        extraPlanes,
      } = setup();

      tmpRotationEuler.set(...rotation);
      if (isFacingBillboard(this.settings.renderMode) || this.settings.renderMode === RenderModeEnum.StretchBillboard) {
        tmpRotationEuler.x = 0;
        tmpRotationEuler.y = 0;
      }

      this.mesh.setMatrixAt(this.cursor, tmpIdentity);

      instancePosition.setXYZ(this.cursor, position[0], position[1], position[2]);
      instanceScale.setXYZ(this.cursor, scale[0], scale[1], scale[2]);
      instanceRotation.setXYZ(this.cursor, tmpRotationEuler.x, tmpRotationEuler.y, tmpRotationEuler.z);

      tmpColor.set(colorStart);
      instanceColor.setXYZ(this.cursor, tmpColor.r, tmpColor.g, tmpColor.b);
      tmpColor.set(colorEnd);
      instanceColorEnd.setXYZ(this.cursor, tmpColor.r, tmpColor.g, tmpColor.b);
      instanceDirection.setXYZ(this.cursor, direction[0], direction[1], direction[2]);
      instanceLifetime.setXY(this.cursor, lifetime[0], lifetime[1]);
      instanceSpeed.setX(this.cursor, speed[0]);
      instanceRotationSpeed.setXYZ(this.cursor, rotationSpeed[0], rotationSpeed[1], rotationSpeed[2]);

      const worldPlane = worldVfxCollisionPlane(
        this.settings.collision,
        emitterPosition ?? [0, 0, 0],
        emitterQuaternion ?? [0, 0, 0, 1]
      );
      instanceCollisionPlane.setXYZ(
        this.cursor,
        worldPlane.planeNormal[0],
        worldPlane.planeNormal[1],
        worldPlane.planeNormal[2]
      );
      instanceCollisionPlane.setW(this.cursor, worldPlane.planeY);
      instanceExtraPlaneCount.setX(
        this.cursor,
        writeVfxExtraPlaneAtlasRow(this.extraCollisionData, this.cursor, extraPlanes ?? [])
      );

      this.cursor++;
      this.cursor = this.cursor % this.settings.nbParticles;
    }

    this.mesh.instanceMatrix.needsUpdate = true;
    instanceColor.needsUpdate = true;
    instanceColorEnd.needsUpdate = true;
    instanceDirection.needsUpdate = true;
    instanceLifetime.needsUpdate = true;
    instanceSpeed.needsUpdate = true;
    instanceRotationSpeed.needsUpdate = true;
    instancePosition.needsUpdate = true;
    instanceScale.needsUpdate = true;
    instanceRotation.needsUpdate = true;
    instanceCollisionPlane.needsUpdate = true;
    instanceExtraPlaneCount.needsUpdate = true;
    this.extraCollisionTexture.needsUpdate = true;
    this.needsUpdate = true;
  }

  /**
   * @gotcha Pass the clock emitters stamp spawn times with (world game time); omitted, it falls back to wall-clock
   * time since construction and particles will not line up.
   */
  public update(time?: number): void {
    const elapsedTime = time ?? ((performance.now() * 0.001) - this.startTimeSeconds);

    this.updateMaterialUniforms(elapsedTime);

    if (this.needsUpdate) {
      this.updateAttributeRanges();
      this.needsUpdate = false;
    }
  }

  private updateAttributeRanges(): void {
    const attributes = [
      this.mesh.instanceMatrix,
      this.mesh.geometry.getAttribute('instanceColor'),
      this.mesh.geometry.getAttribute('instanceColorEnd'),
      this.mesh.geometry.getAttribute('instanceDirection'),
      this.mesh.geometry.getAttribute('instanceLifetime'),
      this.mesh.geometry.getAttribute('instanceSpeed'),
      this.mesh.geometry.getAttribute('instanceRotationSpeed'),
      this.mesh.geometry.getAttribute('instancePosition'),
      this.mesh.geometry.getAttribute('instanceScale'),
      this.mesh.geometry.getAttribute('instanceRotation'),
      this.mesh.geometry.getAttribute('instanceCollisionPlane'),
      this.mesh.geometry.getAttribute('instanceExtraPlaneCount'),
    ];

    attributes.forEach((attr) => {
      const attribute = attr as THREE.BufferAttribute;
      attribute.needsUpdate = true;
    });

    this.lastCursor = this.cursor;
  }

  public getMesh(): THREE.InstancedMesh {
    return this.mesh;
  }

  /**
   * Hide every live instance and reuse slots from 0. Clip rewind keeps previous
   * spawn timestamps in the ring buffer, so those sprites would replay alongside
   * the next cycle unless the pool is cleared.
   */
  public resetParticles(): void {
    const instanceLifetime = this.mesh.geometry.getAttribute('instanceLifetime') as THREE.InterleavedBufferAttribute;
    const count = this.settings.nbParticles;
    for (let i = 0; i < count; i++) {
      // Expired at any clip time >= 0. Duration must stay > 0 so age/duration is not NaN.
      instanceLifetime.setXY(i, -1e6, 1);
    }
    instanceLifetime.needsUpdate = true;
    this.cursor = 0;
    this.lastCursor = 0;
    this.needsUpdate = true;
  }

  /** Scene the mesh is under; avoids relying on `Object3D.scene` typings. */
  protected getMeshScene(): THREE.Scene | null {
    let current: THREE.Object3D | null = this.mesh;
    while (current) {
      if (current instanceof THREE.Scene) {
        return current;
      }
      current = current.parent;
    }
    return null;
  }

  /**
   * @gotcha Capacity, alpha map and geometry are fixed at construction: a changed particle count is stored but the
   * buffers keep their size, so recreate the pool instead.
   */
  public updateSettings(settings: VFXParticlesSettings): void {
    const nextSettings = normalizeVFXParticlesSettings(settings, this.settings);
    const shouldRebuildMaterial = nextSettings.renderMode !== this.settings.renderMode ||
      nextSettings.premultipliedAlpha !== this.settings.premultipliedAlpha ||
      nextSettings.fog !== this.settings.fog ||
      nextSettings.unlit !== this.settings.unlit ||
      (nextSettings.softness > 0) !== (this.settings.softness > 0) ||
      vfxCollisionGpuEnabled(nextSettings.collision) !== vfxCollisionGpuEnabled(this.settings.collision) ||
      haveShadingHooksChanged(this.settings.shadingHooks, nextSettings.shadingHooks);

    this.settings = nextSettings;
    this.applyCommonMaterialSettings(this.material);

    if (shouldRebuildMaterial) {
      this.recreateMaterial();
    }
  }

  public dispose(): void {
    this.store.unregisterEmitter(this.name);
    this.mesh.removeFromParent();
    const geometry = this.mesh.geometry;
    const material = this.material;
    const extraTexture = this.extraCollisionTexture;
    scheduleVfxGpuResourceDispose(() => {
      geometry.dispose();
      material.dispose();
      extraTexture.dispose();
    }, this.gpuRenderer);
  }
}
