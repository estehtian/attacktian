/**
 * FirstPersonArmsNode — the player's own avatar arms, drawn as a first-person viewmodel.
 *
 * A world root (never a child of the pawn: engine code finds the pawn's appearance and state
 * machine with `pawn.getNode`, which would also find these). It copies the camera's world
 * transform every frame and composes only the arm slots of the player's look under itself.
 *
 * Spike: one looping hold clip, no IK. Each frame the whole rig is translated so the
 * right hand sits on the held weapon's first-person hand point, so the arms follow the
 * weapon from hip to ADS.
 */

import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { getComposedHostMesh, resolveBoneForRole } from './avatar-rig.js';
import type { FpsWeaponHandGrip } from '../weapons/fps-weapon.js';

/** Body slots composed into the first-person arms. Looks without them (FullBody) show no arms. */
const FP_ARMS_PARTS: readonly ENGINE.AvatarBodyPart[] = [
  ENGINE.AvatarBodyPart.LeftUpperArm,
  ENGINE.AvatarBodyPart.LeftLowerArm,
  ENGINE.AvatarBodyPart.LeftHand,
  ENGINE.AvatarBodyPart.RightUpperArm,
  ENGINE.AvatarBodyPart.RightLowerArm,
  ENGINE.AvatarBodyPart.RightHand,
];

/** Hold pose for the arms (one looping clip, no IK yet). */
const FP_ARMS_ANIMCONFIG = '@project/assets/characters/config/fp-arms.animconfig.json';

/**
 * Eye position relative to the rig's Head bone, in rig space (metres, +Z = the rig's forward).
 * The rig is placed so this point sits on the camera.
 */
const FP_ARMS_EYE_FROM_HEAD = new THREE.Vector3(0, 0.12, 0.08);

/** Extra offset of the whole rig in camera space (metres, -Z = forward). */
const FP_ARMS_VIEW_OFFSET = new THREE.Vector3(0, 0, 0);

/** The look rig faces +Z; the camera looks down -Z. */
const RIG_YAW = Math.PI;

@ENGINE.GameClass()
export class FirstPersonArmsNode extends ENGINE.SceneNode {
  private camera: THREE.Object3D | null = null;
  private appearance: ENGINE.AvatarAppearanceNode | null = null;
  private anim: ENGINE.AnimationStateMachineNode | null = null;
  private gripProvider: (() => FpsWeaponHandGrip | null) | null = null;
  private rightHand: THREE.Bone | null = null;
  private buildGeneration: number = 0;

  private readonly camPos = new THREE.Vector3();
  private readonly camQuat = new THREE.Quaternion();
  private readonly camScale = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private readonly hand = new THREE.Vector3();
  private readonly rootQuatInv = new THREE.Quaternion();

  public override initialize(options?: ENGINE.SceneNodeOptions): void {
    super.initialize(options);
    this.canEverTick = true;

    const appearance = ENGINE.AvatarAppearanceNode.create({
      name: 'FPArmsAppearance',
      rotation: new THREE.Euler(0, RIG_YAW, 0),
    });
    // Local viewmodel: never part of a replicated entity.
    appearance.replicated = false;
    this.appearance = appearance;
    this.add(appearance);
  }

  /** The camera this rig follows. */
  public followCamera(camera: THREE.Object3D | null): void {
    this.camera = camera;
    this.syncToCamera();
  }

  /** Weapon whose grip the right hand holds (re-read every frame, so loadout swaps just work). */
  public holdGripOf(provider: (() => FpsWeaponHandGrip | null) | null): void {
    this.gripProvider = provider;
  }

  /**
   * Compose the arm slots of `look` (usually the body's composed description).
   * Looks without arm slots (a single FullBody mesh) clear the arms instead.
   */
  public async buildFromLook(look: ENGINE.AvatarDescription): Promise<boolean> {
    const appearance = this.appearance;
    if (!appearance) return false;
    const generation = ++this.buildGeneration;
    this.rightHand = null;

    const armsLook = FirstPersonArmsNode.armsOnly(look);
    if (!armsLook) {
      await appearance.clearAvatar();
      console.warn(`[FirstPersonArms] Look "${look.id}" has no separate arm parts; no first-person arms.`);
      return false;
    }

    const handle = await appearance.applyAvatarDescription(armsLook);
    if (!handle || generation !== this.buildGeneration || !this.isPlaying()) return false;

    appearance.traverse((obj) => {
      obj.castShadow = false;
      obj.frustumCulled = false;
    });

    const host = getComposedHostMesh(appearance);
    if (!host?.getSkinnedMeshData()) {
      console.warn('[FirstPersonArms] Composed arms have no skinned host; cannot pose them.');
      return false;
    }

    await this.alignEyeToCamera(appearance, host);
    const handBoneName = await resolveBoneForRole(host, 'RightHand');
    if (generation !== this.buildGeneration || !this.isPlaying()) return false;
    this.rightHand = (handBoneName && host.getSkinnedMeshData()?.skeleton.getBoneByName(handBoneName)) || null;

    if (!this.anim) {
      this.anim = ENGINE.AnimationStateMachineNode.create({ name: 'FPArmsAnimation', configUrl: FP_ARMS_ANIMCONFIG });
      this.add(this.anim);
    }
    await this.anim.bindModelMesh(host, { configUrl: FP_ARMS_ANIMCONFIG });
    return true;
  }

  public override tickPostPhysics(deltaTime: number): void {
    super.tickPostPhysics(deltaTime);
    this.syncToCamera();
    this.glueHandToGrip();
  }

  public override endPlay(): boolean {
    if (!super.endPlay()) return false;
    this.buildGeneration++;
    this.camera = null;
    this.gripProvider = null;
    this.rightHand = null;
    return true;
  }

  /** Root follows the camera exactly; the rig offset lives on the appearance node. */
  private syncToCamera(): void {
    const camera = this.camera;
    if (!camera) return;
    camera.updateWorldMatrix(true, false);
    camera.matrixWorld.decompose(this.camPos, this.camQuat, this.camScale);
    this.position.copy(this.camPos);
    this.quaternion.copy(this.camQuat);
  }

  /**
   * Translate the rig so the right hand bone lands on the weapon's first-person hand point.
   * Rotation stays camera-aligned; only the clip decides the hand's angle.
   */
  private glueHandToGrip(): void {
    const appearance = this.appearance;
    const hand = this.rightHand;
    const grip = this.gripProvider?.();
    if (!appearance || !hand || !grip || !grip.anchor.visible) return;

    grip.anchor.updateWorldMatrix(true, false);
    this.target.copy(grip.handPosition).applyMatrix4(grip.anchor.matrixWorld);

    hand.updateWorldMatrix(true, false);
    hand.getWorldPosition(this.hand);

    // World delta -> root (camera) frame, which is the appearance node's parent frame.
    this.rootQuatInv.copy(this.quaternion).invert();
    this.target.sub(this.hand).applyQuaternion(this.rootQuatInv);
    appearance.position.add(this.target);
  }

  /** Place the rig so the eye point (Head bone + offset) sits on the camera. */
  private async alignEyeToCamera(
    appearance: ENGINE.AvatarAppearanceNode,
    host: ENGINE.ModelMeshNode,
  ): Promise<void> {
    const headBoneName = await resolveBoneForRole(host, 'Head');
    const skeleton = host.getSkinnedMeshData()?.skeleton;
    const headBone = headBoneName ? skeleton?.getBoneByName(headBoneName) : undefined;
    if (!headBone) {
      console.warn('[FirstPersonArms] No Head bone on the arms rig; keeping the default offset.');
      return;
    }

    appearance.updateWorldMatrix(true, true);
    // Head bone in rig space (the appearance node's local frame).
    const eye = appearance.worldToLocal(headBone.getWorldPosition(new THREE.Vector3()));
    eye.add(FP_ARMS_EYE_FROM_HEAD);

    // appearance.position = viewOffset - R(appearance) * eye
    eye.applyQuaternion(appearance.quaternion);
    appearance.position.copy(FP_ARMS_VIEW_OFFSET).sub(eye);
  }

  /** Same look, arm slots only, no accessories. Null when the look has none of them. */
  private static armsOnly(look: ENGINE.AvatarDescription): ENGINE.AvatarDescription | null {
    const armsLook = ENGINE.cloneAvatarDescription(look);
    const keep = new Set<string>(FP_ARMS_PARTS);

    const bodyParts: Partial<Record<ENGINE.AvatarBodyPart, string>> = {};
    for (const [slot, url] of Object.entries(armsLook.bodyParts)) {
      if (keep.has(slot) && url) bodyParts[slot as ENGINE.AvatarBodyPart] = url;
    }
    if (Object.keys(bodyParts).length === 0) return null;

    armsLook.bodyParts = bodyParts;
    armsLook.items = [];
    if (armsLook.bodyPartSockets) {
      armsLook.bodyPartSockets = Object.fromEntries(
        Object.entries(armsLook.bodyPartSockets).filter(([slot]) => keep.has(slot)),
      );
    }
    if (armsLook.surfaces) {
      armsLook.surfaces = Object.fromEntries(
        Object.entries(armsLook.surfaces).filter(([slot]) => keep.has(slot)),
      );
    }
    return armsLook;
  }
}
