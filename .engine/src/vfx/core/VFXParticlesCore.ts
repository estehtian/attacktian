/**
 * One instanced GPU particle pool, as a backend-agnostic facade over the WebGL and WebGPU implementations.
 * Registers itself in `vfxStore` under its name; `VFXEmitterCore` spawns into it and `GlobalParticleManager` owns it.
 *
 * @gotcha Particle positions are world-space: keep the mesh at the world origin with an identity transform.
 * @gotcha `ShadingHooks` GLSL snippets run only on the WebGL backend; the WebGPU backend ignores them.
 * @see VFXEmitterCore - spawns particles into a pool by its name.
 *
 * @remarks
 * Backend choice, first match wins: the explicit backend option, the renderer type, the global
 * `__GENESYS_VFX_PARTICLES_BACKEND__`, then WebGPU. A pool is a ring buffer of per-instance attributes (spawn time,
 * lifetime, velocity, colours, collision plane); the vertex shader derives position, size and colour from the pool
 * clock, so nothing is simulated on the CPU.
 *
 * @module
 */

import { resolveVFXParticlesBackend } from './VFXParticlesShared.js';
import { VFXParticlesWebGL } from './VFXParticlesWebGL.js';
import { VFXParticlesWebGPU } from './VFXParticlesWebGPU.js';

import type { VFXParticlesSettings } from '../types.js';
import type { vfxStore } from '../VFXStore.js';
import type {
  EmitCallbackSettings,
  EmitCallbackSettingsFn,
  VFXParticlesBackend,
  VFXParticlesConstructorOptions,
  VFXParticlesImplementation,
} from './VFXParticlesShared.js';
import type * as THREE from 'three';

export type {
  EmitCallbackSettings,
  EmitCallbackSettingsFn,
  VFXParticlesBackend,
  VFXParticlesConstructorOptions,
};

/**
 * One instanced GPU particle pool, as a backend-agnostic facade over the WebGL and WebGPU implementations. Registers
 * itself in `vfxStore` under its name; `VFXEmitterCore` spawns into it and `GlobalParticleManager` owns it.
 *
 * @public
 */
export class VFXParticlesCore {
  private readonly implementation: VFXParticlesImplementation;

  /** @gotcha `name` must be unique: `vfxStore` ignores a duplicate with a warning, so emitters never reach it. */
  constructor(
    name: string,
    settings: VFXParticlesSettings = {},
    store?: ReturnType<typeof vfxStore.getState>,
    alphaMap?: THREE.Texture,
    geometry?: THREE.BufferGeometry,
    options?: VFXParticlesConstructorOptions
  ) {
    const backend = resolveVFXParticlesBackend(options);
    this.implementation = backend === 'webgl'
      ? new VFXParticlesWebGL(name, settings, store, alphaMap, geometry, options)
      : new VFXParticlesWebGPU(name, settings, store, alphaMap, geometry, options);
  }

  public getMesh(): THREE.InstancedMesh {
    return this.implementation.getMesh();
  }

  /**
   * @gotcha Pass the clock emitters stamp spawn times with (world game time); omitted, it falls back to wall-clock
   * time since construction and particles will not line up.
   */
  public update(time?: number): void {
    this.implementation.update(time);
  }

  /**
   * @gotcha Capacity, alpha map and geometry are fixed at construction: a changed particle count is stored but the
   * buffers keep their size, so recreate the pool instead.
   */
  public updateSettings(settings: VFXParticlesSettings): void {
    this.implementation.updateSettings(settings);
  }

  public resetParticles(): void {
    this.implementation.resetParticles();
  }

  public dispose(): void {
    this.implementation.dispose();
  }
}
