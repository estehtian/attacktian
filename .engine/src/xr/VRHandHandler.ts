/**
 * Handler for a hand-tracking input source created by `VRInputDevice`: adds the hand and controller groups to the
 * world, shows an Oculus hand model and pointer, and moves a trigger sphere to the index fingertip each frame.
 *
 * @gotcha The fingertip trigger only moves when `update` runs; `VRControllerManager.updateControllers` calls it.
 * @see VRControllerHandler - handler for motion controllers.
 *
 * @remarks
 * `getTargetRayGroup` and `getGripGroup` both return the hand pointer's `pointerObject`, and both return null
 * while the renderer is not presenting.
 *
 * @module
 */

import * as THREE from 'three';
import { OculusHandModel } from 'three/addons/webxr/OculusHandModel.js';
import { OculusHandPointerModel } from 'three/addons/webxr/OculusHandPointerModel.js';

import { CollisionShapeNode } from '../nodes/CollisionShapeNode.js';
import { SceneNode } from '../nodes/SceneNode.js';
import { PhysicsMotionType } from '../physics/PhysicsTypes.js';
import { DefaultCollisionProfile } from '../systems/collision/CollisionTypes.js';
import { logger } from '../utils/Logger.js';

import { VRDeviceHandler } from './VRDeviceHandler.js';

import type { World } from '../game/World.js';

type XRHandSpaceLike = THREE.Group & { joints?: Record<string | number, THREE.Object3D> };

/**
 * Handler for a hand-tracking input source created by `VRInputDevice`: adds the hand and controller groups to the
 * world, shows an Oculus hand model and pointer, and moves a trigger sphere to the index fingertip each frame.
 *
 * @internal @derived
 */
export class VRHandHandler extends VRDeviceHandler {
  private handGroup: XRHandSpaceLike | null = null;
  private handModel: OculusHandModel | null = null;
  private handPointer: OculusHandPointerModel | null = null;
  private pointerRoot: SceneNode | null = null;
  private pointerCollider: CollisionShapeNode | null = null;

  private getXRHandTipObject(): THREE.Object3D | null {
    if (!this.handGroup) return null;
    const hand = this.handGroup;
    if (hand.joints) {
      const tip = hand.joints['index-finger-tip'];
      return tip ?? null;
    }
    return null;
  }

  constructor(
    inputSource: XRInputSource,
    renderer: THREE.WebGLRenderer,
    world: World,
    controllerIndex: number
  ) {
    super(inputSource, renderer, world, controllerIndex);
    this.createVisualModel();
  }


  public getTargetRayGroup(): THREE.Group | null {
    if (!this.renderer?.xr.isPresenting) {
      return null;
    }
    return this.handPointer?.pointerObject as THREE.Group | null;
  }

  public getGripGroup(): THREE.Group | null {
    if (!this.renderer?.xr.isPresenting) {
      return null;
    }
    // For hands there is no separate grip space: the pointer object stands in for it
    return this.handPointer?.pointerObject as THREE.Group | null;
  }

  public createVisualModel(): void {
    if (!this.renderer) {
      return;
    }

    // Add controller groups to scene (important for ray visualization!)
    const controller = this.renderer.xr.getController(this.controllerIndex);
    this.handGroup = this.renderer.xr.getHand(this.controllerIndex);

    controller.setTransient(true);
    this.handGroup.setTransient(true);
    this.world.add(controller);
    this.world.add(this.handGroup);

    // Create hand models
    this.handModel = new OculusHandModel(this.handGroup);
    this.handPointer = new OculusHandPointerModel(this.handGroup, controller);

    this.handGroup.add(this.handModel);
    this.handGroup.add(this.handPointer);

    logger.log(`[VRHandHandler] Created hand model for ${this.getHandedness()} hand`);

    // Create fingertip pointer collider (trigger-only)
    this.createPointerCollider();
  }

  private createPointerCollider(): void {
    const world = this.world;
    if (!world || !this.handGroup) return;

    this.pointerCollider = CollisionShapeNode.create({
      geometry: new THREE.SphereGeometry(1, 16, 12),
      physicsOptions: {
        enabled: true,
        motionType: PhysicsMotionType.KinematicPositionBased,
        gravityScale: 0,
        generateCollisionEvents: true,
        collisionProfile: DefaultCollisionProfile.Trigger
      },
      enableDebugVisualization: false
    });
    this.pointerCollider.name = 'VRPointerCollider';
    this.pointerCollider.scale.setScalar(0.02); // ~2cm radius
    // Make sure physics doesn't try to drive transform
    this.pointerCollider.setPhysicsTransformUpdateFlags({
      sendPosition: true,
      sendRotation: true,
      receivePosition: false,
      receiveRotation: false
    });

    // Create a lightweight entity-root container for the collider
    this.pointerRoot = SceneNode.create({
      isRoot: true,
      children: [this.pointerCollider],
    });
    this.pointerRoot.setTransient(true);
    world.add(this.pointerRoot);
  }

  public override update(): void {
    if (!this.pointerCollider || !this.handGroup) return;
    // Try to get fingertip from hand joints if available
    let worldPos: THREE.Vector3 | null = null;
    const tip = this.getXRHandTipObject();
    if (tip) {
      tip.updateWorldMatrix(true, false);
      worldPos = new THREE.Vector3().setFromMatrixPosition(tip.matrixWorld);
    }

    if (!worldPos) return;

    // Move kinematic trigger to fingertip position
    this.pointerCollider.setWorldPosition(worldPos);
    const physics = this.pointerCollider.getPhysicsEngine();
    if (physics) {
      physics.teleportBody(this.pointerCollider, worldPos);
    }
  }

  public dispose(): void {
    if (this.pointerRoot) {
      this.pointerRoot.destroy();
      this.pointerRoot = null;
      this.pointerCollider = null;
    }
    if (this.handModel && this.handGroup) {
      this.handGroup.remove(this.handModel);
      this.handModel = null;
    }

    if (this.handPointer && this.handGroup) {
      this.handGroup.remove(this.handPointer);
      this.handPointer = null;
    }

    if (this.handGroup && this.handGroup.parent) {
      this.handGroup.parent.remove(this.handGroup);
      this.handGroup = null;
    }

    logger.log(`[VRHandHandler] Disposed hand model for ${this.getHandedness()} hand`);
  }
}
