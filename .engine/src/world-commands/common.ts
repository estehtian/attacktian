/**
 * Type definitions shared by the `WorldCommands` placement helpers: `Transform` for position, rotation and scale,
 * and `ActorMiscInfo` for the name and editor metadata of a placed node.
 *
 * @module
 */
import type * as THREE from 'three';

/** @public @derived namespace-member */
export interface Transform {
  position?: THREE.Vector3;
  rotation?: THREE.Euler;
  scale?: THREE.Vector3;
}

/** @public @derived namespace-member */
export interface ActorMiscInfo {
  name?: string;
  description?: string;
}
