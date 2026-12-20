/**
 * Child node of a `VRPawn` that grabs the root of a `VRGrabbableNode` with a hand ray, using squeeze or select input,
 * and moves it with the hand each pre-physics tick. Registers on the pawn as an `IVRInputHandler` with priority 10.
 *
 * @gotcha The node must have a `VRPawn` as its root; otherwise no handler is registered and grabbing silently does
 * nothing.
 * @gotcha Every held root follows the hand, but only a `PrimitiveNode` root is made kinematic while held (and gets
 * its physics and drop velocity back on release).
 *
 * @remarks
 * `'hand'` mode keeps the grab-time offset from the grabbable's options and aligns to the target ray each tick;
 * `'beam'` mode holds the grab distance along the ray and rotates the node with the wrist. A held node's physics
 * options are restored on release, unless the other hand still holds it. Other input on a held node is forwarded to
 * its `onVRInput` and never consumed.
 *
 * @module
 */

import * as THREE from 'three';

import { PrimitiveNode } from '../../nodes/PrimitiveNode.js';
import { SceneNode } from '../../nodes/SceneNode.js';
import { PhysicsMotionType } from '../../physics/PhysicsTypes.js';
import { EngineClass } from '../../systems/ClassRegistry.js';
import { Delegate } from '../../utils/Delegate.js';
import { VRGrabbableNode } from '../nodes/VRGrabbableNode.js';
import { XRButton } from '../VRControllerManager.js';
import { VRPawn } from '../VRPawn.js';

import type { XRAxis, XRSqueezeEvent } from '../VRControllerManager.js';
import type { IVRInputHandler } from '../VRPawn.js';

/**
 * Child node of a `VRPawn` that grabs the root of a `VRGrabbableNode` with a hand ray, using squeeze or select input,
 * and moves it with the hand each pre-physics tick. Registers on the pawn as an `IVRInputHandler` with priority 10.
 *
 * @public @derived extends-base
 */
@EngineClass('VRGrabNode')
export class VRGrabNode extends SceneNode implements IVRInputHandler {



  private pawn: VRPawn | null = null;
  private attachedActors: Map<'left' | 'right', SceneNode> = new Map();
  private attachmentOptions: Map<'left' | 'right', ReturnType<VRGrabbableNode['getVRAttachmentOptions']>> = new Map();
  private hiddenControllers: Map<'left' | 'right', boolean> = new Map();
  private attachmentOffsets: Map<'left' | 'right', {
    position: THREE.Vector3,
    quaternion: THREE.Quaternion,
    scale: THREE.Vector3,
    prevPhysicsOptions: ReturnType<PrimitiveNode['getPhysicsOptions']> | undefined,
    beam?: {
      distance: number,
      initActorQuat: THREE.Quaternion,
      initControllerQuat: THREE.Quaternion,
      localHitOffset: THREE.Vector3,
    },
  }> = new Map();

  public override beginPlay(): boolean {
    if (!super.beginPlay()) {
      return false;
    }
    const actor = this.getRoot();
    if (actor instanceof VRPawn) {
      this.pawn = actor;
      // High priority so grab/interact consume before teleport
      this.pawn.addVRInputHandler(this, 10);
    }

    return true;
  }

  public override endPlay(): boolean {
    if (!super.endPlay()) {
      return false;
    }
    if (this.pawn) {
      // Release held actors while the pawn is still known (detaching needs it).
      this.detachActorFromHand('left');
      this.detachActorFromHand('right');
      this.pawn.removeVRInputHandler(this);
    }
    this.pawn = null;
    return true;
  }

  public override tickPrePhysics(deltaTime: number): void {
    super.tickPrePhysics(deltaTime);
    const pawn = this.pawn; if (!pawn) return;
    if (this.attachmentOffsets.size === 0) return;

    for (const [hand, actor] of this.attachedActors.entries()) {
      const actorRoot = actor;
      const off = this.attachmentOffsets.get(hand);
      if (!off) continue;

      const controllerGroup: THREE.Group | null = pawn.getControllerManager()?.getControllerGripGroup(hand) ?? null;
      if (!controllerGroup) continue;

      const controllerWorldPos = new THREE.Vector3();
      const controllerWorldQuat = new THREE.Quaternion();
      controllerGroup.getWorldPosition(controllerWorldPos);
      controllerGroup.getWorldQuaternion(controllerWorldQuat);

      if (off.beam) {
        // Beam: keep initial orientation at pickup, then rotate by wrist delta;
        // position so the original hit point stays on the beam target
        const rayPose = pawn.getTargetRayPose(hand);
        if (!rayPose) {
          continue;
        }
        const targetPoint = rayPose.origin.clone().add(rayPose.direction.clone().normalize().multiplyScalar(off.beam.distance));
        // Compute wrist delta since pickup
        const deltaRot = controllerWorldQuat.clone().multiply(off.beam.initControllerQuat.clone().invert());
        const worldQuat = deltaRot.multiply(off.beam.initActorQuat.clone());
        const hitOffsetWorld = off.beam.localHitOffset.clone().applyQuaternion(worldQuat);
        const worldPos = targetPoint.clone().sub(hitOffsetWorld);
        actorRoot.setWorldPosition(worldPos);
        actorRoot.setWorldQuaternion(worldQuat);

      } else {
        const worldPos = controllerWorldPos.clone().add(off.position.clone().applyQuaternion(controllerWorldQuat));
        // hand mode: align forward to current target-ray each tick, then apply local offset
        const rayPose = pawn.getTargetRayPose(hand);
        const controller = pawn.getControllerByHand(hand);
        let worldQuat: THREE.Quaternion;
        if (controller) {
          const gripPose = pawn.getControllerManager()!.getGripPose(controller.inputSource);
          if (gripPose && rayPose) {
            const targetDirection = rayPose.direction.clone().normalize();
            const gripUp = new THREE.Vector3(0, 1, 0).applyQuaternion(gripPose.quaternion);
            const rotationMatrix = new THREE.Matrix4().lookAt(new THREE.Vector3(0,0,0), targetDirection.clone().negate(), gripUp);
            const desiredWorldQuat = new THREE.Quaternion().setFromRotationMatrix(rotationMatrix);
            worldQuat = desiredWorldQuat.clone().multiply(off.quaternion);
          } else {
            worldQuat = controllerWorldQuat.clone().multiply(off.quaternion);
          }
        } else {
          worldQuat = controllerWorldQuat.clone().multiply(off.quaternion);
        }
        actorRoot.setWorldPosition(worldPos);
        actorRoot.setWorldQuaternion(worldQuat);
      }
      actorRoot.scale.copy(off.scale);
      // physics transform will be pushed automatically by physicsEngine.tick via component.syncToPhysics
    }
  }

  public handleSelectStart(event: XRSqueezeEvent): boolean {
    const pawn = this.pawn; if (!pawn) return false;
    const hand = event.inputSource.handedness as 'left' | 'right' | 'none';
    if (hand === 'none') return false;
    if (this.getAttachedActor(hand)) return false;


    const target = this.findGrabbableAtHand(hand);
    if (target && target.comp.canGrab() && target.comp.getVRAttachmentInputType() === 'select') {
      this.attachActorToHand(target.actor, target.comp, hand);
      return true;
    }
    return false;
  }

  public handleSelectEnd(event: XRSqueezeEvent): boolean {
    const pawn = this.pawn; if (!pawn) return false;
    const hand = event.inputSource.handedness as 'left' | 'right' | 'none';
    if (hand === 'none') return false;

    const attached = this.getAttachedActor(hand);
    const comp = attached?.getNode(VRGrabbableNode) ?? null;
    if (comp && comp.getVRAttachmentInputType() === 'select') {
      const vel = pawn.getControllerVelocity(hand) ?? new THREE.Vector3();
      this.detachActorFromHand(hand, vel.clone().multiplyScalar(3));
      return true;
    }

    return false;
  }

  public handleVRButtonDown(inputSource: XRInputSource, button: XRButton, value: number): boolean {
    const pawn = this.pawn; if (!pawn) return false;
    const hand = inputSource.handedness as 'left' | 'right' | 'none';
    if (hand === 'none') return false;

    if (this.forwardToAttached(hand, button, true, value)) return true;

    if (button === XRButton.Squeeze && !this.getAttachedActor(hand)) {
      const target = this.findGrabbableAtHand(hand);
      if (target && target.comp.canGrab() && target.comp.getVRAttachmentInputType() === 'grip') {
        this.attachActorToHand(target.actor, target.comp, hand);
        return true;
      }
    }
    return false;
  }

  public handleVRButtonUp(inputSource: XRInputSource, button: XRButton): boolean {
    const pawn = this.pawn; if (!pawn) return false;
    const hand = inputSource.handedness as 'left' | 'right' | 'none';
    if (hand === 'none') return false;

    if (this.forwardToAttached(hand, button, false, 0)) return true;

    if (button === XRButton.Squeeze) {
      const attached = this.getAttachedActor(hand);
      const comp = attached?.getNode(VRGrabbableNode) ?? null;
      if (comp && comp.getVRAttachmentInputType() === 'grip') {
        const vel = pawn.getControllerVelocity(hand) ?? new THREE.Vector3();
        this.detachActorFromHand(hand, vel.clone().multiplyScalar(3));
        return true;
      }
    }
    return false;
  }

  public handleVRAxisChange(inputSource: XRInputSource, axis: XRAxis, value: number): boolean {
    const pawn = this.pawn; if (!pawn) return false;
    const hand = inputSource.handedness as 'left' | 'right' | 'none';
    if (hand === 'none') return false;
    return this.forwardToAttached(hand, axis, Math.abs(value) > 0.1, value);
  }

  //======================== Attachment Core ========================

  /**
   * Attaches `targetActor` to `hand`, releasing whatever that hand holds first.
   *
   * @gotcha Throws before `beginPlay`; does nothing when the hand has no grip group.
   */
  public attachActorToHand(targetActor: SceneNode, targetComp: VRGrabbableNode, hand: 'left' | 'right'): void {
    const pawn = this.pawn!;
    const controllerGroup: THREE.Group | null = pawn.getControllerManager()!.getControllerGripGroup(hand);
    if (!controllerGroup) return;

    // If this hand already holds something, release it first
    this.detachActorFromHand(hand);

    // If the target actor is already held by the other hand, transfer without restoring physics
    const otherHand: 'left' | 'right' = hand === 'left' ? 'right' : 'left';
    const heldByOther = this.attachedActors.get(otherHand);
    const isTransfer = heldByOther === targetActor;
    const existingRecord = isTransfer ? this.attachmentOffsets.get(otherHand) : null;
    if (isTransfer) {
      // Unmap other hand without restoring physics
      this.attachedActors.delete(otherHand);
      this.attachmentOptions.delete(otherHand);
      this.attachmentOffsets.delete(otherHand);
      // Restore controller visibility for the other hand if we had hidden it
      if (this.hiddenControllers.get(otherHand) && pawn.getControllerManager()) {
        pawn.getControllerManager()!.setControllerVisible(otherHand, true);
        this.hiddenControllers.delete(otherHand);
      }
    }

    const options = targetComp.getVRAttachmentOptions();

    // Store attachment locally
    this.attachedActors.set(hand, targetActor);
    this.attachmentOptions.set(hand, options);

    const attachmentMode = options.attachmentMode ?? 'hand';
    const actorRoot = targetActor;

    // Compute offset without reparenting
    const controllerWorldPos = new THREE.Vector3();
    const controllerWorldQuat = new THREE.Quaternion();
    controllerGroup.getWorldPosition(controllerWorldPos);
    controllerGroup.getWorldQuaternion(controllerWorldQuat);

    const actorWorldPos = new THREE.Vector3();
    const actorWorldQuat = new THREE.Quaternion();
    const actorWorldScale = new THREE.Vector3();
    actorRoot.getWorldPosition(actorWorldPos);
    actorRoot.getWorldQuaternion(actorWorldQuat);
    actorRoot.getWorldScale(actorWorldScale);

    const controllerWorldQuatInv = controllerWorldQuat.clone().invert();
    let offsetPos = actorWorldPos.clone().sub(controllerWorldPos).applyQuaternion(controllerWorldQuatInv);
    let offsetQuat = controllerWorldQuatInv.multiply(actorWorldQuat);
    let localHitOffset: THREE.Vector3 | undefined;
    let desiredDistance: number | undefined;

    if (attachmentMode === 'beam') {
      // compute local hit offset from ray and actual distance along the ray
      const rayPose = pawn.getTargetRayPose(hand);
      localHitOffset = new THREE.Vector3();
      let actualRayDistance = actorWorldPos.clone().sub(controllerWorldPos).length(); // fallback

      if (rayPose) {
        const world = pawn.getWorld();
        const hit = world?.gameLoop?.physicsEngine?.raycast({ origin: rayPose.origin, direction: rayPose.direction, maxDistance: 20 });
        if (hit && hit.hitNode?.getRoot() === targetActor) {
          localHitOffset.copy(hit.hitLocation.clone().sub(actorWorldPos).applyQuaternion(actorWorldQuat.clone().invert()));
          // Calculate distance along the ray from ray origin to hit point
          actualRayDistance = rayPose.origin.distanceTo(hit.hitLocation);
        }
      }

      let useBeamPickupDistance = options.useBeamPickupDistance ?? false;
      if (useBeamPickupDistance && options.beamPickupDistance !== undefined) {
        // Only clamp to beamPickupDistance if actual distance exceeds it
        desiredDistance = actualRayDistance > options.beamPickupDistance ? options.beamPickupDistance : actualRayDistance;
      } else {
        desiredDistance = actualRayDistance;
      }
      offsetPos = new THREE.Vector3(0, 0, -desiredDistance);
      if (options.offsetScale) actorWorldScale.copy(options.offsetScale);
    } else {
      // hand mode: align forward to target-ray, roll from grip-up, then apply optional local offset
      const rayPose = pawn.getTargetRayPose(hand);
      const controller = pawn.getControllerByHand(hand);
      let desiredWorldQuat: THREE.Quaternion | null = null;
      if (controller && rayPose) {
        const gripPose = pawn.getControllerManager()!.getGripPose(controller.inputSource);
        if (gripPose) {
          const targetDirection = rayPose.direction.clone().normalize();
          const gripUp = new THREE.Vector3(0, 1, 0).applyQuaternion(gripPose.quaternion);
          const rotationMatrix = new THREE.Matrix4().lookAt(new THREE.Vector3(0,0,0), targetDirection.clone().negate(), gripUp);
          desiredWorldQuat = new THREE.Quaternion().setFromRotationMatrix(rotationMatrix);
        }
      }
      // offsetQuat is purely the local offset; desiredWorldQuat is applied at tick
      offsetQuat = options.offsetRotation ? new THREE.Quaternion().setFromEuler(options.offsetRotation) : new THREE.Quaternion();
      offsetPos = options.offsetPosition ? options.offsetPosition.clone() : new THREE.Vector3(0, 0, 0);
      if (options.offsetScale) actorWorldScale.copy(options.offsetScale); else actorWorldScale.set(1,1,1);
    }

    // Set kinematic control and disable receive-from-physics while held (only if not transferring)
    let prevPhysics: ReturnType<PrimitiveNode['getPhysicsOptions']> | undefined;
    if (actorRoot instanceof PrimitiveNode) {
      prevPhysics = isTransfer
        ? (existingRecord?.prevPhysicsOptions ?? actorRoot.getPhysicsOptions())
        : actorRoot.getPhysicsOptions();
      if (!isTransfer) {
        actorRoot.overridePhysicsOptions({
          ...(prevPhysics ?? {}),
          motionType: PhysicsMotionType.KinematicPositionBased,
          enabled: true,
        });
        actorRoot.setPhysicsTransformUpdateFlags({
          sendPosition: true,
          sendRotation: true,
          receivePosition: false,
          receiveRotation: false,
        });
      }
    }

    // Every held root follows the hand through its offset; only PrimitiveNode roots have physics to restore.
    const record = {
      position: offsetPos,
      quaternion: offsetQuat,
      scale: actorWorldScale.clone(),
      prevPhysicsOptions: prevPhysics ? { ...prevPhysics } : undefined,
    } as {
      position: THREE.Vector3,
      quaternion: THREE.Quaternion,
      scale: THREE.Vector3,
      prevPhysicsOptions: ReturnType<PrimitiveNode['getPhysicsOptions']> | undefined,
      beam?: { distance: number, initActorQuat: THREE.Quaternion, initControllerQuat: THREE.Quaternion, localHitOffset: THREE.Vector3 },
    };
    if (attachmentMode === 'beam') {
      record.beam = {
        distance: desiredDistance ?? offsetPos.length(),
        initActorQuat: actorWorldQuat.clone(),
        initControllerQuat: controllerWorldQuat.clone(),
        localHitOffset: localHitOffset ?? new THREE.Vector3(),
      };
    }
    this.attachmentOffsets.set(hand, record);

    // Notify grabbable via delegate
    targetComp.onGrabStart.invoke(hand);
    if (options.hideController && pawn.getControllerManager()) {
      pawn.getControllerManager()!.setControllerVisible(hand, false);
      this.hiddenControllers.set(hand, true);
    }
    this.onActorAttachedToHand.invoke(hand, targetActor);
  }

  /**
   * Releases the node held by `hand`, if any.
   *
   * @gotcha `dropVelocity` is applied to physics only when passed in; the `onGrabEnd` delegate falls back to the
   * controller velocity.
   */
  public detachActorFromHand(hand: 'left' | 'right', dropVelocity?: THREE.Vector3): void {
    const pawn = this.pawn;
    const actor = this.attachedActors.get(hand);
    if (!actor || !pawn) return;
    const actorRoot = actor;
    const world = pawn.getWorld();

    if (actorRoot instanceof PrimitiveNode) {
    // If the same actor is still held by the other hand, do NOT restore physics yet
      const stillHeldByOther = Array.from(this.attachedActors.entries()).some(([h, a]) => h !== hand && a === actor);
      const offset = this.attachmentOffsets.get(hand);
      if (!stillHeldByOther && offset) {
        const prev = offset.prevPhysicsOptions ?? {};
        actorRoot.overridePhysicsOptions({ ...prev });
        actorRoot.setPhysicsTransformUpdateFlags({
          sendPosition: true,
          sendRotation: true,
          receivePosition: true,
          receiveRotation: true,
        });
      }

      // Apply drop velocity if provided
      if (dropVelocity && world) {
        world.gameLoop?.physicsEngine?.setLinearVelocity(actorRoot, dropVelocity);
      }
    }
    // Notify grabbable via delegate
    const comp = actor.getNode(VRGrabbableNode);
    comp?.onGrabEnd.invoke(hand, dropVelocity ?? this.pawn?.getControllerVelocity(hand) ?? undefined);

    if (this.hiddenControllers.get(hand) && pawn.getControllerManager()) {
      pawn.getControllerManager()!.setControllerVisible(hand, true);
      this.hiddenControllers.delete(hand);
    }
    this.attachedActors.delete(hand);
    this.attachmentOptions.delete(hand);
    this.attachmentOffsets.delete(hand);
    this.onActorDetachedFromHand.invoke(hand);
  }

  private forwardToAttached(hand: 'left' | 'right', control: XRButton | XRAxis, pressed: boolean, value: number): boolean {
    const attached = this.getAttachedActor(hand);
    const comp = attached?.getNode(VRGrabbableNode) ?? null;
    comp?.onVRInput.invoke(hand, control, pressed, value);
    return false;
  }

  private findGrabbableAtHand(hand: 'left' | 'right'):
    { actor: SceneNode, comp: VRGrabbableNode, distance: number } | null {
    const pawn = this.pawn!;
    const world = pawn.getWorld();
    if (!world) return null;

    const rayPose = pawn.getTargetRayPose(hand);
    if (!rayPose) return null;

    const hits = world.gameLoop?.physicsEngine?.raycastAll({
      origin: rayPose.origin,
      direction: rayPose.direction,
      maxDistance: 10,
      ignoredRootNodes: [pawn]
    }) ?? [];

    let best: { actor: SceneNode, comp: VRGrabbableNode, distance: number } | null = null;
    for (const hit of hits) {
      const actor = hit.hitNode?.getRoot() ?? null;
      if (!actor) continue;
      const comp = actor?.getNode(VRGrabbableNode);
      if (!comp) continue;
      const dist = hit.distance;
      if (!best || dist < best.distance) {
        best = { actor, comp, distance: dist };
      }
    }
    return best;
  }

  public getAttachedActor(hand: 'left' | 'right'): SceneNode | null {
    return this.attachedActors.get(hand) ?? null;
  }

  public readonly onActorAttachedToHand: Delegate<[hand: 'left' | 'right', actor: SceneNode], void> = new Delegate();
  public readonly onActorDetachedFromHand: Delegate<[hand: 'left' | 'right'], void> = new Delegate();
}
