/**
 * Object3D that spawns particles into a named `VFXParticlesCore` pool through `vfxStore`, driven each frame by
 * `VFXNode` or `GlobalParticleManager`. Spawn counts follow a clip clock; sub-emitter bursts are predicted at spawn.
 *
 * @gotcha Call `bindVfxSubEmitters` once on the full emitter list: unbound, sub-emitter links fire nothing and
 * link targets spawn on their own clock.
 * @see VFXParticlesCore - the pool this emitter writes into.
 *
 * @remarks
 * Each `update` advances two clocks: one that wraps for looping bursts, and a clip-absolute one that samples the clip
 * keyframes (rate, size, speed, light, colour). Emission is gated by delay, duration or end time, loop and the burst
 * list. Every spawned particle is stamped with the time passed to `update`, and is run through
 * `predictSubEmitterFires`; fires that fall due are sent to sibling emitters as triggered bursts.
 *
 * @module
 */

import * as THREE from 'three';

import { logger } from '../../utils/Logger.js';
import { createRng } from '../../utils/noise/rng.js';
import {
  integrateClipNumber,
  normalizeClipNumberKeys,
  normalizeClipTintKeys,
  sampleClipNumber,
  sampleClipTint,
} from '../clipKeyframes.js';
import {
  normalizeEmitterBursts,
  resolveEmitterDuration,
  resolveEmitterStart,
  resolveEmitterStop,
} from '../clipTime.js';
import { resolveColorRamp } from '../colorRamp.js';
import {
  DEFAULT_VFX_LIGHT_COLOR,
  DEFAULT_VFX_LIGHT_DECAY,
  DEFAULT_VFX_LIGHT_DISTANCE,
  DEFAULT_VFX_LIGHT_INTENSITY,
  vfxEmitterLightWeight,
} from '../emitterLight.js';
import { normalizeVFXCollision, vfxCollisionGpuEnabled } from '../planeCollision.js';
import {
  normalizeVFXSubEmitters,
  predictSubEmitterFires,
  subEmitterTargetIndices,
} from '../subEmitters.js';
import { gatherVfxExtraPlanesFromScene } from '../VFXCollisionPlaneNode.js';
import { vfxStore } from '../VFXStore.js';

import type { Rng } from '../../utils/noise/rng.js';
import type { Vec3Tuple, WorldVfxExtraPlane } from '../planeCollision.js';
import type { NormalizedVFXSubEmitter, VFXSubEmitterFire } from '../subEmitters.js';
import type { VFXClipNumberKey, VFXClipTintKey, VFXDefinitionJSON, VFXEmitterSettings, VFXParticlesSettings, VFXSubEmitterSettings } from '../types.js';
import type { EmitCallbackSettings } from './VFXParticlesShared.js';

const worldPosition = new THREE.Vector3();
const worldQuaternion = new THREE.Quaternion();
const worldRotation = new THREE.Euler();
const worldScale = new THREE.Vector3();
const triggeredOrigin = new THREE.Vector3();
const triggeredDirection = new THREE.Vector3();

type EmitterRuntimeSettings = Required<Omit<VFXEmitterSettings, 'name' | 'endTime' | 'bursts' | 'clipRate' | 'clipSize' | 'clipSpeed' | 'clipLight' | 'clipColor' | 'subEmitters'>> & {
  endTime?: number;
  bursts: number[];
  clipRate: VFXClipNumberKey[];
  clipSize: VFXClipNumberKey[];
  clipSpeed: VFXClipNumberKey[];
  clipLight: VFXClipNumberKey[];
  clipColor: VFXClipTintKey[];
  subEmitters: NormalizedVFXSubEmitter[];
};

/** @public @derived reachable */
export interface VFXSubEmitterGraph {
  selfIndex: number;
  emitters: readonly VFXEmitterCore[];
  particles: readonly VFXParticlesSettings[];
  emitterSettings: readonly VFXEmitterSettings[];
  clipEmissionEnabled: boolean;
}

interface EmitOverrides {
  origin?: THREE.Vector3;
  spawnTime?: number;
  direction?: Vec3Tuple;
  colorStart?: string;
  colorEnd?: string;
}

function isBoundVfxEmitterCore(
  value: VFXEmitterCore | null | undefined
): value is VFXEmitterCore {
  return value != null && typeof value.bindSubEmitterGraph === 'function';
}

/**
 * Wire sibling emitters so collision/death bursts can target each other.
 * Targets of a sub-emitter link skip clip-time spawn (rain splash).
 * Incomplete or tearing-down lists are ignored — preview unmount leaves holes.
 *
 * @public
 */
export function bindVfxSubEmitters(
  emitters: Array<VFXEmitterCore | null | undefined>,
  definition: Pick<VFXDefinitionJSON, 'emitters' | 'particles'>
): void {
  if (emitters.length !== definition.emitters.length) {
    return;
  }
  for (let i = 0; i < emitters.length; i++) {
    if (!isBoundVfxEmitterCore(emitters[i])) {
      return;
    }
  }
  const cores = emitters as VFXEmitterCore[];
  const targets = subEmitterTargetIndices(definition.emitters);
  for (let i = 0; i < cores.length; i++) {
    cores[i].bindSubEmitterGraph({
      selfIndex: i,
      emitters: cores,
      particles: definition.particles,
      emitterSettings: definition.emitters,
      clipEmissionEnabled: !targets.has(i),
    });
  }
}

/**
 * Object3D that spawns particles into a named `VFXParticlesCore` pool through `vfxStore`, driven each frame by
 * `VFXNode` or `GlobalParticleManager`. Spawn counts follow a clip clock; sub-emitter bursts are predicted at spawn.
 *
 * @public @derived reachable
 */
export class VFXEmitterCore extends THREE.Object3D {
  private settings: EmitterRuntimeSettings;
  private emitted: number = 0;
  private elapsedTime: number = 0;
  /** Clip-absolute clock. Looping burst wraps `elapsedTime` for spawn; keys still use this. */
  private clipElapsedTime: number = 0;
  private currentTime: number = 0;
  private lastBurstIndex: number = -1;
  private shouldEmit: boolean;
  private emitterName: string;
  private localDirection: boolean;
  private store: ReturnType<typeof vfxStore.getState>;
  private pointLight: THREE.PointLight | null = null;
  private subGraph: VFXSubEmitterGraph | null = null;
  private pendingSubEmits: VFXSubEmitterFire[] = [];
  private clipEmissionEnabled: boolean = true;
  /** Seed for spawn randomness; null keeps `Math.random` (the historical behaviour). */
  private randomSeed: number | null = null;
  private rng: Rng | null = null;

  /**
   * @gotcha `emitterName` is the pool's registration name: with no pool under it, every spawn only logs a warning
   * and creates nothing.
   */
  constructor(
    emitterName: string,
    settings: VFXEmitterSettings = {},
    store?: ReturnType<typeof vfxStore.getState>,
    localDirection: boolean = false,
    autoStart: boolean = true
  ) {
    super();
    this.emitterName = emitterName;
    // The authored flag wins over the constructor default (it used to be ignored until updateSettings).
    this.localDirection = settings.useLocalDirection ?? localDirection;
    this.shouldEmit = autoStart;
    this.store = store ?? vfxStore.getState();

    this.settings = {
      particlesIndex: settings.particlesIndex ?? 0,
      duration: settings.duration ?? 1,
      nbParticles: settings.nbParticles ?? 1000,
      spawnMode: settings.spawnMode ?? 'time',
      loop: settings.loop ?? false,
      delay: settings.delay ?? 0,
      endTime: settings.endTime,
      bursts: normalizeEmitterBursts(settings.bursts),
      clipRate: normalizeClipNumberKeys(settings.clipRate),
      clipSize: normalizeClipNumberKeys(settings.clipSize),
      clipSpeed: normalizeClipNumberKeys(settings.clipSpeed),
      clipLight: normalizeClipNumberKeys(settings.clipLight),
      clipColor: normalizeClipTintKeys(settings.clipColor),
      colorStart: settings.colorStart ?? ['white', 'skyblue'],
      colorEnd: settings.colorEnd ?? [],
      colorRamp: settings.colorRamp ?? [],
      particlesLifetime: settings.particlesLifetime ?? [0.1, 1],
      speed: settings.speed ?? [5, 20],
      size: settings.size ?? [0.1, 1],
      startPositionMin: settings.startPositionMin ?? [-1, -1, -1],
      startPositionMax: settings.startPositionMax ?? [1, 1, 1],
      startRotationMin: settings.startRotationMin ?? [0, 0, 0],
      startRotationMax: settings.startRotationMax ?? [0, 0, 0],
      rotationSpeedMin: settings.rotationSpeedMin ?? [0, 0, 0],
      rotationSpeedMax: settings.rotationSpeedMax ?? [0, 0, 0],
      directionMin: settings.directionMin ?? [0, 0, 0],
      directionMax: settings.directionMax ?? [0, 0, 0],
      useLocalDirection: settings.useLocalDirection ?? localDirection,
      emitLight: settings.emitLight ?? false,
      lightColor: settings.lightColor ?? DEFAULT_VFX_LIGHT_COLOR,
      lightIntensity: settings.lightIntensity ?? DEFAULT_VFX_LIGHT_INTENSITY,
      lightDistance: settings.lightDistance ?? DEFAULT_VFX_LIGHT_DISTANCE,
      lightDecay: settings.lightDecay ?? DEFAULT_VFX_LIGHT_DECAY,
      subEmitters: normalizeVFXSubEmitters(settings.subEmitters),
    };
    this.syncLight();
  }

  private pickEmitColors(clipTint: string | null): { colorStart: string; colorEnd: string } {
    if (clipTint) {
      if (this.settings.colorRamp.length >= 2) {
        const ramp = resolveColorRamp(this.settings);
        return {
          colorStart: clipTint,
          colorEnd: ramp[ramp.length - 1].color,
        };
      }
      return {
        colorStart: clipTint,
        colorEnd: clipTint,
      };
    }

    if (this.settings.colorRamp.length >= 2) {
      const ramp = resolveColorRamp(this.settings);
      return {
        colorStart: ramp[0].color,
        colorEnd: ramp[ramp.length - 1].color,
      };
    }

    const colorStart = this.settings.colorStart[
      this.randInt(0, this.settings.colorStart.length - 1)
    ];
    return {
      colorStart,
      colorEnd: this.settings.colorEnd?.length
        ? this.settings.colorEnd[this.randInt(0, this.settings.colorEnd.length - 1)]
        : colorStart,
    };
  }

  private random(): number {
    return this.rng ? this.rng.next() : Math.random();
  }

  private randFloat(min: number, max: number): number {
    return this.random() * (max - min) + min;
  }

  private randInt(min: number, max: number): number {
    return Math.floor(this.random() * (max - min + 1)) + min;
  }

  /**
   * Seeds spawn randomness (positions, directions, sizes, speeds, colours, lifetimes). The sequence
   * restarts on every reset (`startEmitting(true)`, `restart()`, a clip rewind), so a seeded effect
   * replays identically. `null` restores `Math.random`.
   */
  public setRandomSeed(seed: number | null): void {
    this.randomSeed = seed === null || !Number.isFinite(seed) ? null : (Math.floor(seed) >>> 0);
    this.reseed();
  }

  public getRandomSeed(): number | null {
    return this.randomSeed;
  }

  private reseed(): void {
    this.rng = this.randomSeed === null ? null : createRng(this.randomSeed);
  }

  /** True while emission is on (between start and stop). */
  public isEmitting(): boolean {
    return this.shouldEmit;
  }

  public stopEmitting(): void {
    this.shouldEmit = false;
    this.syncLight();
  }

  /** @gotcha Without `reset` a finished one-shot emitter stays exhausted; pass true to replay it. */
  public startEmitting(reset: boolean = false): void {
    if (reset) {
      this.reseed();
      this.emitted = 0;
      this.resetClipClock();
      this.lastBurstIndex = -1;
      this.pendingSubEmits = [];
    }
    this.shouldEmit = true;
    this.syncLight();
  }

  public bindSubEmitterGraph(graph: VFXSubEmitterGraph | null): void {
    this.subGraph = graph;
    this.clipEmissionEnabled = graph?.clipEmissionEnabled ?? true;
    if (!graph) {
      this.pendingSubEmits = [];
    }
  }

  /**
   * Burst used by sub-emitters. Does not consume clip spawn budget or require burst mode.
   */
  public emitTriggeredBurst(event: VFXSubEmitterFire): void {
    const count = Math.max(
      0,
      Math.floor(event.count ?? this.settings.nbParticles)
    );
    if (count <= 0) {
      return;
    }

    const overrides: EmitOverrides = {
      spawnTime: event.fireTime,
    };
    if (event.inherit.position) {
      triggeredOrigin.set(event.position[0], event.position[1], event.position[2]);
      overrides.origin = triggeredOrigin;
    }
    if (event.inherit.direction) {
      const length = Math.hypot(event.velocity[0], event.velocity[1], event.velocity[2]);
      if (length > 1e-8) {
        triggeredDirection.set(
          event.velocity[0] / length,
          event.velocity[1] / length,
          event.velocity[2] / length
        );
        overrides.direction = [triggeredDirection.x, triggeredDirection.y, triggeredDirection.z];
      }
    }
    if (event.inherit.color) {
      overrides.colorStart = event.colorStart;
      overrides.colorEnd = event.colorEnd;
    }
    this.emitParticles(count, overrides);
  }

  /**
   * Drive elapsed from clip time. Rewinding resets spawn counters so catch-up can re-fire.
   */
  public syncClipTime(clipTime: number): void {
    const next = Math.max(0, clipTime);
    if (next + 1e-6 < this.clipElapsedTime) {
      this.reseed();
      this.emitted = 0;
      this.lastBurstIndex = -1;
      this.pendingSubEmits = [];
    }
    this.resetClipClock(next);
  }

  /**
   * @param time - Spawn time to stamp, on the pool's clock (world game time). Without it the burst takes the time of
   *   the last `update`, which is stale on an emitter that nothing updates, so its particles appear already expired.
   * @gotcha Burst mode only; it spawns just the unspent budget, so a repeat call does nothing without `reset`.
   */
  public emitAtPos(position: THREE.Vector3 | null, reset: boolean = false, time?: number): void {
    if (this.settings.spawnMode !== 'burst') {
      logger.error('This function is meant to be used with burst spawn mode only.');
      return;
    }

    if (time !== undefined) {
      this.currentTime = time;
    }

    if (reset) {
      this.emitted = 0;
      this.resetClipClock();
      this.lastBurstIndex = -1;
    }

    const rate = this.settings.nbParticles - this.emitted;

    if (position) {
      this.position.copy(position);
    }

    if (rate > 0) {
      this.emitParticles(rate);
      this.emitted += rate;
    }
  }

  /**
   * Restart a looping burst when the current delay+duration cycle has elapsed.
   */
  private restartLoopingBurstCycle(): void {
    if (
      !this.settings.loop ||
      this.settings.spawnMode !== 'burst' ||
      resolveEmitterDuration(this.settings) <= 0
    ) {
      return;
    }

    const cycleEnd = resolveEmitterStop(this.settings);
    if (this.elapsedTime < cycleEnd) {
      return;
    }

    this.emitted = 0;
    // Extra bursts are clip-absolute one-shots; keep lastBurstIndex so they do not repeat.
    const duration = resolveEmitterDuration(this.settings);
    const delay = resolveEmitterStart(this.settings);
    this.elapsedTime = delay + ((this.elapsedTime - delay) % duration);
  }

  private emitParticles(rate: number, overrides?: EmitOverrides): void {
    this.updateWorldMatrix(true, true);
    const worldMatrix = this.matrixWorld;
    worldMatrix.decompose(worldPosition, worldQuaternion, worldScale);
    worldRotation.setFromQuaternion(worldQuaternion);
    const origin = overrides?.origin ?? worldPosition;
    const spawnTime = overrides?.spawnTime ?? this.currentTime;
    const sizeMul = sampleClipNumber(this.settings.clipSize, this.clipElapsedTime, 1);
    const speedMul = sampleClipNumber(this.settings.clipSpeed, this.clipElapsedTime, 1);
    const clipTint = sampleClipTint(this.settings.clipColor, this.clipElapsedTime);
    const extraPlanes = this.gatherBatchExtraPlanes(origin);
    const spawned: EmitCallbackSettings[] = [];

    this.store.emit(this.emitterName, rate, () => {
      const randSize = this.randFloat(this.settings.size[0], this.settings.size[1]) * sizeMul;
      const colors = overrides?.colorStart
        ? { colorStart: overrides.colorStart, colorEnd: overrides.colorEnd ?? overrides.colorStart }
        : this.pickEmitColors(clipTint);

      const dir = new THREE.Vector3();
      if (overrides?.direction) {
        dir.set(overrides.direction[0], overrides.direction[1], overrides.direction[2]);
      } else {
        dir.set(
          this.randFloat(this.settings.directionMin[0], this.settings.directionMax[0]),
          this.randFloat(this.settings.directionMin[1], this.settings.directionMax[1]),
          this.randFloat(this.settings.directionMin[2], this.settings.directionMax[2])
        );
        if (this.localDirection) {
          dir.applyQuaternion(worldQuaternion);
        }
      }

      const settings: EmitCallbackSettings = {
        position: [
          origin.x + this.randFloat(this.settings.startPositionMin[0], this.settings.startPositionMax[0]),
          origin.y + this.randFloat(this.settings.startPositionMin[1], this.settings.startPositionMax[1]),
          origin.z + this.randFloat(this.settings.startPositionMin[2], this.settings.startPositionMax[2]),
        ],
        direction: [dir.x, dir.y, dir.z],
        scale: [randSize, randSize, randSize],
        rotation: [
          worldRotation.x + this.randFloat(this.settings.startRotationMin[0], this.settings.startRotationMax[0]),
          worldRotation.y + this.randFloat(this.settings.startRotationMin[1], this.settings.startRotationMax[1]),
          worldRotation.z + this.randFloat(this.settings.startRotationMin[2], this.settings.startRotationMax[2]),
        ],
        rotationSpeed: [
          this.randFloat(this.settings.rotationSpeedMin[0], this.settings.rotationSpeedMax[0]),
          this.randFloat(this.settings.rotationSpeedMin[1], this.settings.rotationSpeedMax[1]),
          this.randFloat(this.settings.rotationSpeedMin[2], this.settings.rotationSpeedMax[2]),
        ],
        lifetime: [
          spawnTime,
          this.randFloat(this.settings.particlesLifetime[0], this.settings.particlesLifetime[1]),
        ],
        colorStart: colors.colorStart,
        colorEnd: colors.colorEnd,
        speed: [this.randFloat(this.settings.speed[0], this.settings.speed[1]) * speedMul],
        emitterPosition: [origin.x, origin.y, origin.z],
        emitterQuaternion: [worldQuaternion.x, worldQuaternion.y, worldQuaternion.z, worldQuaternion.w],
        extraPlanes,
      };
      spawned.push(settings);
      return settings;
    });

    this.scheduleSubEmitters(spawned);
  }

  private gatherBatchExtraPlanes(origin: THREE.Vector3): WorldVfxExtraPlane[] {
    const collision = normalizeVFXCollision(
      this.subGraph?.particles[this.settings.particlesIndex]?.collision
    );
    if (!vfxCollisionGpuEnabled(collision) || collision.maxExtraPlanes <= 0) {
      return [];
    }
    return gatherVfxExtraPlanesFromScene(
      this,
      [origin.x, origin.y, origin.z],
      collision
    );
  }

  private scheduleSubEmitters(spawns: EmitCallbackSettings[]): void {
    const graph = this.subGraph;
    if (!graph || this.settings.subEmitters.length === 0 || spawns.length === 0) {
      return;
    }
    const particles = graph.particles[this.settings.particlesIndex] ?? {};
    const gravity = (particles.gravity ?? [0, 0, 0]) as Vec3Tuple;
    const collision = normalizeVFXCollision(particles.collision);

    for (const spawn of spawns) {
      const fires = predictSubEmitterFires({
        position: spawn.position,
        direction: spawn.direction,
        speed: spawn.speed[0],
        lifetime: spawn.lifetime[1],
        spawnTime: spawn.lifetime[0],
        colorStart: spawn.colorStart,
        colorEnd: spawn.colorEnd,
        gravity,
        collision,
        emitterPosition: spawn.emitterPosition ?? [0, 0, 0],
        emitterQuaternion: spawn.emitterQuaternion ?? [0, 0, 0, 1],
        extraPlanes: spawn.extraPlanes ?? [],
        links: this.settings.subEmitters,
      });
      this.pendingSubEmits.push(...fires);
    }
  }

  private flushSubEmits(): void {
    if (this.pendingSubEmits.length === 0) {
      return;
    }
    const graph = this.subGraph;
    if (!graph) {
      this.pendingSubEmits = [];
      return;
    }

    const due: VFXSubEmitterFire[] = [];
    const later: VFXSubEmitterFire[] = [];
    for (const event of this.pendingSubEmits) {
      if (event.fireTime <= this.currentTime + 1e-4) {
        due.push(event);
      } else {
        later.push(event);
      }
    }
    this.pendingSubEmits = later;
    for (const event of due) {
      if (event.emitterIndex === graph.selfIndex) {
        continue;
      }
      const target = graph.emitters[event.emitterIndex];
      target?.emitTriggeredBurst(event);
    }
  }

  private fireScheduledBursts(): void {
    const bursts = this.settings.bursts;
    if (bursts.length === 0 || !this.shouldEmit) {
      return;
    }

    const delay = resolveEmitterStart(this.settings);
    const skipDelayBurst = this.settings.spawnMode === 'burst';

    for (let i = this.lastBurstIndex + 1; i < bursts.length; i++) {
      const burstTime = bursts[i];
      if (burstTime - this.elapsedTime > 1e-4) {
        break;
      }
      this.lastBurstIndex = i;
      if (skipDelayBurst && Math.abs(burstTime - delay) < 1e-4) {
        continue;
      }
      this.emitParticles(this.burstCountAt(burstTime));
    }
  }

  /**
   * @gotcha `time` is stamped into each particle as its spawn time, so it must be on the same clock the pool's
   * `update` receives (world game time), or particles appear expired or late.
   */
  public update(time: number, delta: number): void {
    this.currentTime = time;
    if (this.clipEmissionEnabled) {
      this.restartLoopingBurstCycle();
      this.fireScheduledBursts();

      if (this.emitted < this.settings.nbParticles || this.settings.loop) {
        if (this.shouldEmit) {
          const delay = resolveEmitterStart(this.settings);
          const duration = resolveEmitterDuration(this.settings);
          const particlesToEmit = this.settings.spawnMode === 'burst'
            ? (this.elapsedTime >= delay ? this.burstCountAt(delay) : 0)
            : this.timeModeTargetCount(delay, duration);

          const rate = particlesToEmit - this.emitted;
          if (rate > 0 && this.elapsedTime >= delay) {
            this.emitParticles(rate);
            this.emitted += rate;
          }
        }
      }
      this.elapsedTime += delta;
      this.clipElapsedTime += delta;
    }
    this.flushSubEmits();
    this.syncLight();
  }

  /**
   * Merge defined fields only. Preview passes sparse objects with `undefined` keys;
   * `Object.assign` would wipe constructor defaults and crash spawn (`directionMin[0]`).
   */
  public updateSettings(settings: VFXEmitterSettings): void {
    const next = this.settings as unknown as Record<string, unknown>;
    for (const [key, value] of Object.entries(settings)) {
      if (value === undefined || key === 'name') {
        continue;
      }
      if (key === 'bursts' && Array.isArray(value)) {
        next.bursts = normalizeEmitterBursts(value as number[]);
        continue;
      }
      if (
        (key === 'clipRate' || key === 'clipSize' || key === 'clipSpeed' || key === 'clipLight')
        && Array.isArray(value)
      ) {
        next[key] = normalizeClipNumberKeys(value as VFXClipNumberKey[]);
        continue;
      }
      if (key === 'clipColor' && Array.isArray(value)) {
        next.clipColor = normalizeClipTintKeys(value as VFXClipTintKey[]);
        continue;
      }
      if (key === 'subEmitters' && Array.isArray(value)) {
        next.subEmitters = normalizeVFXSubEmitters(value as VFXSubEmitterSettings[]);
        continue;
      }
      next[key] = value;
    }
    if (settings.useLocalDirection !== undefined) {
      this.localDirection = settings.useLocalDirection;
    }
    this.syncLight();
  }

  public getPointLight(): THREE.PointLight | null {
    return this.pointLight;
  }

  public override dispose(): void {
    this.disposeLight();
    super.dispose();
  }

  private syncLight(): void {
    if (!this.settings.emitLight) {
      this.disposeLight();
      return;
    }

    if (!this.pointLight) {
      this.pointLight = new THREE.PointLight();
      this.pointLight.castShadow = false;
      this.pointLight.name = 'VFXEmitterLight';
      this.add(this.pointLight);
    }

    const weight = vfxEmitterLightWeight(this.settings, this.clipElapsedTime, this.shouldEmit);
    const intensityMul = sampleClipNumber(this.settings.clipLight, this.clipElapsedTime, 1);
    this.pointLight.color.set(this.settings.lightColor);
    this.pointLight.intensity = this.settings.lightIntensity * weight * intensityMul;
    this.pointLight.distance = this.settings.lightDistance;
    this.pointLight.decay = this.settings.lightDecay;
    this.pointLight.visible = weight > 0 && this.pointLight.intensity > 0;
  }

  private disposeLight(): void {
    if (!this.pointLight) {
      return;
    }
    this.pointLight.removeFromParent();
    this.pointLight.dispose();
    this.pointLight = null;
  }

  public restart(): void {
    this.reseed();
    this.emitted = 0;
    this.resetClipClock();
    this.lastBurstIndex = -1;
    this.pendingSubEmits = [];
    this.syncLight();
  }

  private resetClipClock(time: number = 0): void {
    this.elapsedTime = time;
    this.clipElapsedTime = time;
  }

  private burstCountAt(time: number): number {
    return Math.max(
      0,
      Math.round(this.settings.nbParticles * sampleClipNumber(this.settings.clipRate, time, 1))
    );
  }

  private timeModeTargetCount(delay: number, duration: number): number {
    const safeDuration = Math.max(duration, 1e-6);
    if (this.settings.clipRate.length === 0) {
      return Math.max(
        0,
        Math.floor(((this.elapsedTime - delay) / safeDuration) * this.settings.nbParticles)
      );
    }
    const hi = this.settings.loop
      ? this.elapsedTime
      : Math.min(this.elapsedTime, resolveEmitterStop(this.settings));
    return Math.max(
      0,
      Math.floor(
        (this.settings.nbParticles / safeDuration)
        * integrateClipNumber(this.settings.clipRate, delay, Math.max(delay, hi))
      )
    );
  }
}
