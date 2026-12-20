/**
 * Where a loadout weapon sits: on the player's camera in first person, or in an enemy's (or
 * another player's) right hand. One {@link WeaponGrip} per weapon; the weapon passes its own
 * offsets in {@link WeaponGripConfig}.
 */

import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

/** firstPerson = on the camera; aim / patrol = in the right-hand socket. */
export type FpsWeaponGripMode = 'aim' | 'patrol' | 'firstPerson';

/** Where the first-person right hand holds a weapon: a point on the weapon mesh. */
export interface FpsWeaponHandGrip {
  /** The weapon mesh the point is measured on (the hand follows it through ADS and recoil). */
  readonly anchor: THREE.Object3D;
  /** RightHand bone origin in the mesh's local space (metres). */
  readonly handPosition: THREE.Vector3;
}

export interface GripPose {
  readonly position: THREE.Vector3;
  readonly rotation: THREE.Euler;
}

/**
 * A weapon's offsets. Hand poses move the weapon node inside the right-hand socket; in a hand,
 * the muzzle points along the node's −X and the grip sits at the socket.
 */
export interface WeaponGripConfig {
  readonly aim: GripPose;
  readonly patrol: GripPose;
  /** First person: the right hand's point on the mesh, in the mesh's local space. */
  readonly fpHand: THREE.Vector3;
  /** Mesh rotation in the hand. A mesh authored with the barrel along −X needs a 180° yaw. */
  readonly handMeshRotation?: THREE.Euler;
}

/** What {@link WeaponGrip} moves on its weapon. */
export interface GripHost {
  /** The weapon node: hand poses move it inside the socket. */
  readonly node: THREE.Object3D;
  mesh(): THREE.Object3D | null;
  /** The first-person mesh offset (the engine's `modelTransform`). */
  firstPersonTransform(): { position?: THREE.Vector3; rotation?: THREE.Euler; scale?: THREE.Vector3 } | undefined;
  /** The mesh's rest pose changed: recoil and reload animations return to it. */
  setRestPose(position: THREE.Vector3, rotation: THREE.Euler): void;
}

/** Run `callback` once the model has loaded (now, if it already has or is not a model). */
export function whenModelLoaded(mesh: THREE.Object3D | null, callback: () => void): void {
  if (!(mesh instanceof ENGINE.ModelMeshNode) || mesh.isModelLoaded()) {
    callback();
    return;
  }
  const onLoaded = (): void => {
    mesh.onMeshLoaded.remove(onLoaded);
    callback();
  };
  mesh.onMeshLoaded.add(onLoaded);
}

export class WeaponGrip {
  constructor(
    private readonly host: GripHost,
    private readonly config: WeaponGripConfig,
  ) {}

  /** Move the weapon into `mode`'s pose, after its model has loaded. */
  public apply(mode: FpsWeaponGripMode): void {
    const node = this.host.node;
    if (mode === 'firstPerson') {
      node.position.set(0, 0, 0);
      node.rotation.set(0, 0, 0);
    }
    const mesh = this.host.mesh();
    if (!mesh) return;
    whenModelLoaded(mesh, () => {
      if (mode === 'firstPerson') {
        const t = this.host.firstPersonTransform();
        mesh.position.copy(t?.position ?? new THREE.Vector3());
        mesh.rotation.copy(t?.rotation ?? new THREE.Euler());
        mesh.scale.copy(t?.scale ?? new THREE.Vector3(1, 1, 1));
      } else {
        // In a hand, the offset is on the weapon node and the mesh sits at its origin.
        const pose = mode === 'aim' ? this.config.aim : this.config.patrol;
        node.position.copy(pose.position);
        node.rotation.copy(pose.rotation);
        mesh.position.set(0, 0, 0);
        mesh.rotation.copy(this.config.handMeshRotation ?? new THREE.Euler());
        mesh.scale.set(1, 1, 1);
      }
      this.host.setRestPose(mesh.position, mesh.rotation);
    });
  }

  public handGrip(): FpsWeaponHandGrip | null {
    const anchor = this.host.mesh();
    return anchor ? { anchor, handPosition: this.config.fpHand } : null;
  }

  /** Run `callback` once the weapon's model has loaded. */
  public whenVisualReady(callback: () => void): void {
    whenModelLoaded(this.host.mesh(), callback);
  }
}

/** Degrees to a rotation, for grip tables. */
export function eulerDeg(x: number, y: number, z: number): THREE.Euler {
  return new THREE.Euler(THREE.MathUtils.degToRad(x), THREE.MathUtils.degToRad(y), THREE.MathUtils.degToRad(z));
}

/** In the mannequin's two-handed aim pose: level, upright and pointing where the enemy faces. */
export const HAND_AIM_ROTATION = eulerDeg(-115, -83.2, 164.9);
/** In the mannequin's idle and walk: carried low in the right hand, muzzle 35° down. */
export const HAND_PATROL_ROTATION = eulerDeg(40, -86.2, -72.7);

/** The rifle mesh (the rifle and the grenade launcher). */
export const RIFLE_GRIP: WeaponGripConfig = {
  aim: { position: new THREE.Vector3(0.007, 0.089, 0.046), rotation: HAND_AIM_ROTATION },
  patrol: { position: new THREE.Vector3(0.002, 0.051, 0.086), rotation: HAND_PATROL_ROTATION },
  fpHand: new THREE.Vector3(0.19, -0.125, -0.054),
};
