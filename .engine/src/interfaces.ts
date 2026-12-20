/**
 * Type definitions shared across engine modules: `IDisposer` for releasing node resources, and the environment
 * contract that sky and environment nodes implement so `GenesysScene` can read their background, lighting and fog.
 *
 * @gotcha `GenesysScene` applies only the first registered `ISceneEnvironmentSource` whose node is not hidden; every
 * later source is ignored.
 * @see Disposer - the `IDisposer` implementation passed to `SceneNode` dispose calls.
 *
 * @module
 */

import type { SceneNode } from './nodes/SceneNode.js';
import type * as THREE from 'three';
import type { Node } from 'three/webgpu';

/** @public @derived reachable */
export interface IDisposer {
  disposeNode(object: THREE.Object3D): void;
}

/**
 * Scene-level visual state applied by {@link GenesysScene} from an
 * {@link ISceneEnvironmentSource}. Mirrors the environment-related fields on
 * {@link THREE.Scene} (background, environment, and WebGPU/TSL node variants). Fog is owned by `FogNode`.
 *
 * `overrideMaterial` is intentionally omitted — it is a transient render-pass
 * override, not persistent scene environment state.
 *
 * @public @derived reachable
 */
export interface SceneEnvironmentData {
  sceneNode: SceneNode;
  /** Uniform color, flat texture, or skybox/env map. */
  background?: THREE.Color | THREE.Texture | null;
  backgroundIntensity?: number;
  backgroundBlurriness?: number;
  backgroundRotation?: THREE.Euler;
  /** WebGPU/TSL background (takes precedence over {@link background} when set). */
  backgroundNode?: Node | null;
  environment?: THREE.Texture | null;
  environmentIntensity?: number;
  environmentRotation?: THREE.Euler;
  /** WebGPU/TSL environment (takes precedence over {@link environment} when set). */
  environmentNode?: Node<'vec3'> | null;
}

/** @public @derived reachable */
export interface ISceneEnvironmentSource {
  getSceneEnvironmentData() : SceneEnvironmentData;
}
