/**
 * Pawn for WebXR play: owns a `VRControllerManager`, forwards its controller events to registered input handlers,
 * tracks hand-ray hover over grabbable or interactable actors, and moves the XR reference space for teleport and
 * snap turn.
 *
 * @gotcha The VR child nodes (`VRGrabNode`, `VRTeleportNode`, `VRSnapTurnNode`, `VRInteractNode`) register as input
 * handlers only when their root is a `VRPawn`; elsewhere they silently do nothing.
 * @gotcha Controller tracking is set up in `beginPlay` only when the game loop has XR enabled with a WebGL renderer;
 * otherwise the manager has no devices and no VR events fire.
 *
 * @remarks
 * Input handlers (`IVRInputHandler`) run highest priority first, then in registration order; the first one that
 * returns true consumes the event. Teleport and snap turn change the XR reference space, not the pawn transform, while
 * XR is presenting. `initialize` always adds a child camera named VRCamera at `CHARACTER_HEIGHT`.
 *
 * @module
 */

import * as THREE from 'three';

import { CAMERA_FAR, CAMERA_FOV, CAMERA_NEAR, CHARACTER_HEIGHT } from '../const.js';
import { Pawn } from '../entities/Pawn.js';
import { SceneNode } from '../nodes/SceneNode.js';
import { EngineClass } from '../systems/ClassRegistry.js';
import { Delegate } from '../utils/Delegate.js';
import { logger } from '../utils/Logger.js';

// Target detection is based on VRGrabbableNode / VRInteractableNode children, not VR-specific actor subclasses
import { VRBaseNode } from './nodes/VRBaseNode.js';
import { VRGrabbableNode } from './nodes/VRGrabbableNode.js';
import { VRInteractableNode } from './nodes/VRInteractableNode.js';
import { VRControllerManager } from './VRControllerManager.js';
import { VRNode } from './VRNode.js';

import type { ControllerInfo, VRControllerOptions, XRAxis , XRButton, XRSqueezeEvent } from './VRControllerManager.js';
import type { PawnOptions } from '../entities/Pawn.js';

/** @public @derived reachable */
export interface VRPawnOptions extends PawnOptions {
  /** Options for the VR controller manager */
  controllerOptions?: VRControllerOptions;
  /** False keeps the pawn's `VRTeleportNode` children from reacting to input (default true; they still need adding). */
  enableTeleportation?: boolean;
  /** False keeps the pawn's `VRSnapTurnNode` children from reacting to input (default true; they still need adding). */
  enableSnapTurn?: boolean;
  /** Snap turn angle in degrees, applied to the pawn's `VRSnapTurnNode` children; unset keeps each node's `angleDeg`. */
  snapTurnAngle?: number;
  /** Teleport range, applied to the pawn's `VRTeleportNode` children; unset keeps each node's `maxDistance`. */
  maxTeleportDistance?: number;
}

/**
 * Interface for actors that want to handle VR input
 *
 * @public @derived reachable
 */
export interface IVRInputHandler {
  handleVRButtonDown?(inputSource: XRInputSource, button: XRButton, value: number): boolean;
  handleVRButtonUp?(inputSource: XRInputSource, button: XRButton): boolean;
  handleVRAxisChange?(inputSource: XRInputSource, axis: XRAxis, value: number): boolean;
  handleSelectStart?(event: XRSqueezeEvent): boolean;
  handleSelect?(event: XRSqueezeEvent): boolean;
  handleSelectEnd?(event: XRSqueezeEvent): boolean;
  handleSqueezeStart?(event: XRSqueezeEvent): boolean;
  handleSqueeze?(event: XRSqueezeEvent): boolean;
  handleSqueezeEnd?(event: XRSqueezeEvent): boolean;
}


/**
 * Pawn for WebXR play: owns a `VRControllerManager`, forwards its controller events to registered input handlers,
 * tracks hand-ray hover over grabbable or interactable actors, and moves the XR reference space for teleport and snap
 * turn.
 *
 * @public @derived extends-base
 */
@EngineClass('VRPawn')
export class VRPawn extends Pawn {



  private controllerManager: VRControllerManager | null = null;
  private xrRenderer: THREE.WebGLRenderer | null = null;

  // Registered VR input handlers with priorities
  private vrInputHandlers: { handler: IVRInputHandler; priority: number; seq: number }[] = [];
  private vrHandlerSeq: number = 0;

  // WebXR reference space management
  private baseReferenceSpace: XRReferenceSpace | null = null;
  private currentReferenceSpace: XRReferenceSpace | null = null;

  // Tracking space management for proper rotation around player
  private trackingSpaceOriginInWorldSpace = new THREE.Vector3(0, 0, 0);
  private trackingSpaceHeadingDegrees = 0;

  // VR hand attachment state moved to VRGrabNode

  // Controller state (visibility flags) and velocity tracking
  private hiddenControllers: Map<'left' | 'right', boolean> = new Map();
  private controllerVelocities: Map<'left' | 'right', THREE.Vector3> = new Map();
  private previousControllerPositions: Map<'left' | 'right', THREE.Vector3> = new Map();

  private hoverNodeByHand: { left: SceneNode | null; right: SceneNode | null } = { left: null, right: null };
  private pendingTeleportTarget: THREE.Vector3 | null = null;
  private frozenHeadLocalXZ: THREE.Vector3 | null = null;

  // VR-specific options stored as member variables
  public controllerOptions?: VRControllerOptions;
  /** Overrides `angleDeg` on `VRSnapTurnNode` children when they begin play; unset keeps their own angle. */
  public snapTurnAngle?: number;
  /** False keeps `VRTeleportNode` children from registering as input handlers when they begin play. */
  public enableTeleportation: boolean = true;
  /** False keeps `VRSnapTurnNode` children from registering as input handlers when they begin play. */
  public enableSnapTurn: boolean = true;
  /** Overrides `maxDistance` on `VRTeleportNode` children when they begin play; unset keeps their own range. */
  public maxTeleportDistance?: number;

  /** Delegate fired when VR session starts */
  public readonly onVRSessionStart: Delegate<[XRSession], void> = new Delegate();
  /** Delegate fired when VR session ends */
  public readonly onVRSessionEnd: Delegate<[], void> = new Delegate();
  /** Delegate fired when a controller is added */
  public readonly onControllerAdded: Delegate<[ControllerInfo], void> = new Delegate();
  /** Delegate fired when a controller is removed */
  public readonly onControllerRemoved: Delegate<[XRInputSource], void> = new Delegate();
  /** Delegate fired every frame for each tracked controller, with its target-ray group */
  public readonly onControllerUpdated: Delegate<[XRInputSource, THREE.Object3D], void> = new Delegate();

  constructor() {
    super();
    // Initialize controller manager - will be created when added to world
    this.controllerManager = null; // Will be set in beginPlay
  }

  public override initialize(options?: VRPawnOptions): void {
    super.initialize(options);

    // Always creates a new VR camera as a child of the pawn
    const camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, CAMERA_NEAR, CAMERA_FAR);
    camera.name = 'VRCamera';
    camera.position.set(0, CHARACTER_HEIGHT, 0);
    this.add(camera);

    // Store VR-specific options
    this.controllerOptions = options?.controllerOptions ?? this.controllerOptions;
    this.snapTurnAngle = options?.snapTurnAngle ?? this.snapTurnAngle;
    this.enableTeleportation = options?.enableTeleportation ?? this.enableTeleportation;
    this.enableSnapTurn = options?.enableSnapTurn ?? this.enableSnapTurn;
    this.maxTeleportDistance = options?.maxTeleportDistance ?? this.maxTeleportDistance;
  }

  //====================================================================================================
  // Public VR input handler registration
  //====================================================================================================

  public addVRInputHandler(handler: IVRInputHandler, priority: number = 0): void {
    if (this.vrInputHandlers.some(e => e.handler === handler)) return;
    this.vrInputHandlers.push({ handler, priority, seq: this.vrHandlerSeq++ });
  }

  public removeVRInputHandler(handler: IVRInputHandler): void {
    const index = this.vrInputHandlers.findIndex(e => e.handler === handler);
    if (index !== -1) {
      this.vrInputHandlers.splice(index, 1);
    }
  }

  public setVRInputHandlerPriority(handler: IVRInputHandler, priority: number): void {
    const entry = this.vrInputHandlers.find(e => e.handler === handler);
    if (entry) entry.priority = priority;
  }

  private getOrderedVRHandlers(): IVRInputHandler[] {
    return this.vrInputHandlers
      .slice()
      .sort((a, b) => (b.priority - a.priority) || (a.seq - b.seq))
      .map(e => e.handler);
  }

  /**
   * Gets the VR controller manager
   *
   * @internal
   */
  public getControllerManager(): VRControllerManager | null {
    return this.controllerManager ?? null;
  }

  public isXRPresenting(): boolean {
    return !!this.xrRenderer?.xr.isPresenting;
  }

  public isTeleportReady(): boolean {
    if (!this.xrRenderer?.xr.isPresenting) return false;
    const frame = this.xrRenderer.xr.getFrame();
    const referenceSpace = this.xrRenderer.xr.getReferenceSpace();
    return !!(frame && referenceSpace && this.baseReferenceSpace);
  }

  /** Capture or clear the head local XZ to use for the next teleport. */
  public setTeleportHeadLocalXZ(xz: THREE.Vector3 | null): void {
    this.frozenHeadLocalXZ = xz ? xz.clone() : null;
  }

  /** Get current head local XZ (relative to reference space), if available. */
  public getCurrentHeadLocalPositionXZ(): THREE.Vector3 | null {
    if (!this.xrRenderer?.xr.isPresenting) return null;
    const frame = this.xrRenderer.xr.getFrame();
    const referenceSpace = this.baseReferenceSpace ?? this.xrRenderer.xr.getReferenceSpace();
    if (!frame || !referenceSpace) return null;
    const viewerPose = frame.getViewerPose(referenceSpace);
    if (!viewerPose) return null;
    return new THREE.Vector3(
      viewerPose.transform.position.x,
      0,
      viewerPose.transform.position.z
    );
  }

  public override beginPlay(): boolean {
    if (!super.beginPlay()) {
      return false;
    }
    // Create controller manager now that we have a world (if not already created)
    const world = this.getWorld();
    if (world && !this.controllerManager) {
      this.controllerManager = new VRControllerManager(world, this.controllerOptions);
      this.setupControllerEventHandlers();
    }

    // Auto-setup VR tracking if XR is enabled in the game loop
    const gameLoop = world?.gameLoop;
    try {
      if (gameLoop?.isXREnabled()) {
        const webGLRenderer = gameLoop?.renderer?.native.asWebGL();
        if (webGLRenderer) {
          this.setupVRTracking(webGLRenderer);
        }
      }
    } catch (_e) {
      logger.error('[VRPawn] Failed to setup VR tracking:', _e);
    }

    // Always keep controllers updated automatically each frame
    this.onTickPrePhysics.add((_node, deltaTime) => {
      this.updateControllers(deltaTime);
    });
    this.onTickPostPhysics.add(() => {
      if (this.pendingTeleportTarget && this.isTeleportReady()) {
        const target = this.pendingTeleportTarget.clone();
        this.pendingTeleportTarget = null;
        const session = this.xrRenderer!.xr.getSession()!;
        this.performWebXRTeleportation(session, target);
      }
    });

    return true;
  }

  private setupControllerEventHandlers(): void {
    // Forward controller manager events
    this.controllerManager!.onControllerAdded.add((controllerInfo) => {
      this.onControllerAdded.invoke(controllerInfo);
    });

    this.controllerManager!.onControllerRemoved.add((inputSource) => {
      this.onControllerRemoved.invoke(inputSource);
    });

    this.controllerManager!.onControllerUpdated.add((inputSource, device) => {
      const controllerGroup = device.getTargetRayGroup();
      if (controllerGroup) {
        this.onControllerUpdated.invoke(inputSource, controllerGroup);
      }
    });
  }

  private setupDirectVRInputHandling(): void {
    if (!this.controllerManager) return;

    // Connect to button events
    this.controllerManager.onButtonDown.add((event) => {
      this.handleVRButtonDown(event.inputSource, event.button, event.buttonState.value);
    });

    this.controllerManager.onButtonUp.add((event) => {
      this.handleVRButtonUp(event.inputSource, event.button);
    });

    // Connect to axis events
    this.controllerManager.onAxisChanged.add((event) => {
      this.handleVRAxisChange(event.inputSource, event.axis, event.axisValue);
    });

    // Connect to WebXR gesture events
    this.controllerManager.onSqueezeStart.add((event) => {
      this.handleSqueezeStart(event);
    });

    this.controllerManager.onSqueeze.add((event) => {
      this.handleSqueeze(event);
    });

    this.controllerManager.onSqueezeEnd.add((event) => {
      this.handleSqueezeEnd(event);
    });

    this.controllerManager.onSelectStart.add((event) => {
      this.handleSelectStart(event);
    });

    this.controllerManager.onSelect.add((event) => {
      this.handleSelect(event);
    });

    this.controllerManager.onSelectEnd.add((event) => {
      this.handleSelectEnd(event);
    });
  }

  /**
   * Gets controller info by handedness
   *
   * @gotcha Throws before `beginPlay` has created the controller manager (also true of `getControllers`).
   */
  public getControllerByHand(handedness: 'left' | 'right'): ControllerInfo | null {
    return this.controllerManager!.getControllerByHand(handedness);
  }

  /** Gets all active controllers */
  public getControllers(): ControllerInfo[] {
    return this.controllerManager!.getControllers();
  }


  /**
   * Gets the target ray pose for a specific hand for raycasting.
   * @param hand - The hand to get the ray pose for
   * @returns Object with ray origin and direction, or null if not available
   */
  public getTargetRayPose(hand: 'left' | 'right'): { origin: THREE.Vector3; direction: THREE.Vector3 } | null {
    if (!this.controllerManager) {
      return null;
    }

    // Find the input source for this hand
    const controller = this.getControllerByHand(hand);
    if (!controller) {
      return null;
    }

    // Get ray pose directly from input source
    return this.controllerManager.getTargetRayPose(controller.inputSource);
  }

  /**
   * Updates controllers (call this every frame)
   * @param deltaTime - Seconds since the last update, used for controller velocities
   */
  public updateControllers(deltaTime: number = 1 / 60): void {
    this.controllerManager!.updateControllers();
    this.updateControllerVelocities(deltaTime);
    (['left','right'] as const).forEach((hand) => this.updateVRHover(hand));
  }

  private updateVRHover(hand: 'left' | 'right'): void {
    const rayPose = this.getTargetRayPose(hand);
    if (!rayPose) return;
    const target = this.findVRTargetAtRay(rayPose.origin, rayPose.direction);
    const next: SceneNode | null = target?.actor ?? null;
    this.handleHoverTransition(hand, next, target?.rayHit?.hitLocation);
  }

  private handleHoverTransition(hand: 'left' | 'right', next: SceneNode | null, point?: THREE.Vector3): void {
    const prev = this.hoverNodeByHand[hand];
    if (prev !== next) {
      if (prev) this.forEachHoverReceiver(prev, receiver => receiver.onVRHoverEnd?.(hand));
      if (next && point) this.forEachHoverReceiver(next, receiver => receiver.onVRHoverStart?.(hand, point));
      this.hoverNodeByHand[hand] = next;
    } else if (next && point) {
      this.forEachHoverReceiver(next, receiver => receiver.onVRHover?.(hand, point));
    }
  }

  /** Calls `fn` on the hovered actor when it is a `VRNode`, then on each `VRBaseNode` in its subtree. */
  private forEachHoverReceiver(actor: SceneNode, fn: (receiver: VRNode | VRBaseNode) => void): void {
    if (actor instanceof VRNode) fn(actor);
    for (const node of actor.getNodes(VRBaseNode)) fn(node);
  }


  /**
   * Sets up VR tracking with the provided renderer
   *
   * @gotcha Returns silently when `renderer.xr.enabled` is false. `beginPlay` already calls it for an XR-enabled game
   * loop; a second call adds duplicate session and input listeners.
   */
  public setupVRTracking(renderer: THREE.WebGLRenderer): void {
    if (!renderer.xr.enabled) {
      return;
    }

    // Store reference to the renderer for teleportation
    this.xrRenderer = renderer;

    // Ensure controller manager is created
    const world = this.getWorld();
    if (!this.controllerManager && world) {
      this.controllerManager = new VRControllerManager(world, this.controllerOptions);
      this.setupControllerEventHandlers();
    }

    // Set up controller manager with the renderer and direct VR input handling
    if (this.controllerManager) {
      this.controllerManager.setupWithRenderer(renderer);
      this.setupDirectVRInputHandling();
    }

    // Listen for session events to forward them
    renderer.xr.addEventListener('sessionstart', () => {
      const session = renderer.xr.getSession();
      if (session) {
        this.setupReferenceSpaces(session);
        this.onVRSessionStart.invoke(session);
      }
    });

    renderer.xr.addEventListener('sessionend', () => {
      this.baseReferenceSpace = null;
      this.currentReferenceSpace = null;
      this.onVRSessionEnd.invoke();
    });
  }



  private async setupReferenceSpaces(session: XRSession): Promise<void> {
    try {
      // Try to get local-floor reference space first
      this.baseReferenceSpace = await session.requestReferenceSpace('local-floor');
    } catch (e) {
      try {
        // Fallback to viewer space with floor offset
        const viewerSpace = await session.requestReferenceSpace('viewer');
        const floorOffset = new XRRigidTransform({x: 0, y: -1.5, z: 0});
        this.baseReferenceSpace = viewerSpace.getOffsetReferenceSpace(floorOffset);
      } catch (e2) {
        logger.error('[VRPawn] Failed to create reference space:', e2);
        return;
      }
    }

    // Initially, current reference space is the same as base
    this.currentReferenceSpace = this.baseReferenceSpace;
    // Ensure renderer uses our reference space immediately
    if (this.xrRenderer) {
      this.xrRenderer.xr.setReferenceSpace(this.currentReferenceSpace);
    }
  }

  /** Handle VR button down events */
  public handleVRButtonDown(inputSource: XRInputSource, button: XRButton, value: number): boolean {
    for (const handler of this.getOrderedVRHandlers()) {
      if (handler.handleVRButtonDown && handler.handleVRButtonDown(inputSource, button, value)) {
        return true;
      }
    }
    return false;
  }

  /** Handle VR button up events */
  public handleVRButtonUp(inputSource: XRInputSource, button: XRButton): boolean {
    for (const handler of this.getOrderedVRHandlers()) {
      if (handler.handleVRButtonUp && handler.handleVRButtonUp(inputSource, button)) {
        return true;
      }
    }
    return false;
  }

  /** Handle VR axis changes for teleportation and snap turning */
  public handleVRAxisChange(inputSource: XRInputSource, axis: XRAxis, value: number): boolean {
    for (const handler of this.getOrderedVRHandlers()) {
      if (handler.handleVRAxisChange && handler.handleVRAxisChange(inputSource, axis, value)) {
        return true;
      }
    }
    return false;
  }

  private performWebXRTeleportation(session: XRSession, targetPosition: THREE.Vector3): void {
    if (!this.baseReferenceSpace || !this.xrRenderer) {
      logger.error('[VRPawn] No base reference space available');
      return;
    }

    try {
      const frame = this.xrRenderer.xr.getFrame();
      const referenceSpace = this.baseReferenceSpace;
      if (!frame || !referenceSpace) {
        logger.error('[VRPawn] No frame or reference space available for teleportation');
        return;
      }

      // Get the current viewer pose to understand player's offset from tracking center
      const viewerPose = frame.getViewerPose(referenceSpace);
      if (!viewerPose) {
        logger.error('[VRPawn] No viewer pose available for teleportation');
        return;
      }

      // Calculate player's feet position in world space using current heading and origin
      const localXZ = this.frozenHeadLocalXZ ? this.frozenHeadLocalXZ.clone() : new THREE.Vector3(
        viewerPose.transform.position.x,
        0,
        viewerPose.transform.position.z
      );
      const worldRotation = new THREE.Matrix4().makeRotationY(this.trackingSpaceHeadingDegrees * Math.PI / 180);
      const rotatedXZ = localXZ.clone().applyMatrix4(worldRotation);
      const playerInWorldSpaceOld = this.trackingSpaceOriginInWorldSpace.clone().add(rotatedXZ);

      // Calculate offset from tracking space origin to player's feet (y stays 0)
      const playerOffsetInWorldSpace = rotatedXZ.clone();

      // Update tracking space origin so that origin + playerOffset == new target position
      this.trackingSpaceOriginInWorldSpace.subVectors(targetPosition, playerOffsetInWorldSpace);

      // Create the new reference space transform based on current heading and new position
      const invOrientation = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        -this.trackingSpaceHeadingDegrees * Math.PI / 180
      );

      const invPosition = this.trackingSpaceOriginInWorldSpace.clone().negate().applyQuaternion(invOrientation);

      const teleportTransform = new XRRigidTransform(
        {
          x: invPosition.x,
          y: invPosition.y,
          z: invPosition.z
        },
        {
          x: invOrientation.x,
          y: invOrientation.y,
          z: invOrientation.z,
          w: invOrientation.w
        }
      );

      // Create new offset reference space
      this.currentReferenceSpace = this.baseReferenceSpace.getOffsetReferenceSpace(teleportTransform);

      // Update the renderer's reference space
      this.xrRenderer.xr.setReferenceSpace(this.currentReferenceSpace);

      // Clear frozen head after applying teleport
      this.frozenHeadLocalXZ = null;

    } catch (error) {
      logger.error('[VRPawn] WebXR teleportation failed:', error);
    }
  }

  //====================================================================================================
  // Public helpers for rotation/teleportation invoked by components
  //====================================================================================================

  public getSnapTurnAngleDegrees(): number | undefined {
    return this.snapTurnAngle;
  }

  public yawByDegrees(degrees: number): void {
    if (this.xrRenderer?.xr.isPresenting && this.currentReferenceSpace) {
      const session = this.xrRenderer.xr.getSession();
      if (session) {
        this.performWebXRSnapTurnDegrees(session, degrees);
        return;
      }
    }
    const radians = (degrees * Math.PI) / 180;
    this.rotateY(radians);
  }

  /**
   * Teleports the player to a world position by offsetting the XR reference space.
   *
   * @gotcha Does nothing when XR is not presenting; until the first XR frame is ready the target is queued and the
   * latest call wins.
   */
  public applyTeleportTo(targetPosition: THREE.Vector3): void {
    if (this.isXRPresenting()) {
      if (this.isTeleportReady()) {
        const session = this.xrRenderer!.xr.getSession()!;
        this.performWebXRTeleportation(session, targetPosition);
      } else {
        this.pendingTeleportTarget = targetPosition.clone();
      }
      return;
    }
    // In VR-only mode, do nothing if XR isn't presenting
  }

  private performWebXRSnapTurnDegrees(session: XRSession, degrees: number): void {
    if (!this.baseReferenceSpace || !this.xrRenderer) {
      logger.error('[VRPawn] No base reference space available for snap turn');
      return;
    }

    try {
      const frame = this.xrRenderer.xr.getFrame();
      const referenceSpace = this.currentReferenceSpace ?? this.baseReferenceSpace;
      if (!frame || !referenceSpace) {
        logger.error('[VRPawn] No frame or reference space available for snap turn');
        return;
      }

      const viewerPose = frame.getViewerPose(referenceSpace);
      if (!viewerPose) {
        logger.error('[VRPawn] No viewer pose available for snap turn');
        return;
      }

      const headPose = { transform: viewerPose.transform };

      const rotationDelta = degrees;
      const angleRadians = rotationDelta * Math.PI / 180;

      const playerInWorldSpaceOld = new THREE.Vector3(
        headPose.transform.position.x,
        0,
        headPose.transform.position.z
      );

      const playerOffsetInWorldSpaceOld = new THREE.Vector3();
      playerOffsetInWorldSpaceOld.subVectors(playerInWorldSpaceOld, this.trackingSpaceOriginInWorldSpace);

      const rotationMatrix = new THREE.Matrix4().makeRotationY(angleRadians);
      const playerOffsetInWorldSpaceNew = playerOffsetInWorldSpaceOld.clone().applyMatrix4(rotationMatrix);

      this.trackingSpaceHeadingDegrees += rotationDelta;

      this.trackingSpaceOriginInWorldSpace.subVectors(playerInWorldSpaceOld, playerOffsetInWorldSpaceNew);

      const invOrientation = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        -this.trackingSpaceHeadingDegrees * Math.PI / 180
      );

      const invPosition = this.trackingSpaceOriginInWorldSpace.clone().negate().applyQuaternion(invOrientation);

      const snapTurnTransform = new XRRigidTransform(
        {
          x: invPosition.x,
          y: invPosition.y,
          z: invPosition.z
        },
        {
          x: invOrientation.x,
          y: invOrientation.y,
          z: invOrientation.z,
          w: invOrientation.w
        }
      );

      this.currentReferenceSpace = this.baseReferenceSpace.getOffsetReferenceSpace(snapTurnTransform);
      this.xrRenderer.xr.setReferenceSpace(this.currentReferenceSpace);

    } catch (error) {
      logger.error('[VRPawn] WebXR snap turn (degrees) failed:', error);
    }
  }

  /** Get current hover target for a hand (if any) */
  public getHoverTarget(hand: 'left' | 'right'): { actor: VRNode; rayHit: any } | null {
    const rayPose = this.getTargetRayPose(hand);
    if (!rayPose) return null;
    const target = this.findVRTargetAtRay(rayPose.origin, rayPose.direction);
    if (target?.actor instanceof VRNode) {
      return { actor: target.actor, rayHit: target.rayHit };
    }
    return null;
  }

  // Legacy grip press/release removed; handled by external handlers/components

  private handleSqueezeStart(event: XRSqueezeEvent): void {
    for (const handler of this.getOrderedVRHandlers()) {
      if (handler.handleSqueezeStart && handler.handleSqueezeStart(event)) {
        return;
      }
    }
  }

  private handleSqueeze(event: XRSqueezeEvent): void {
    for (const handler of this.getOrderedVRHandlers()) {
      if (handler.handleSqueeze && handler.handleSqueeze(event)) {
        return;
      }
    }
  }

  private handleSqueezeEnd(event: XRSqueezeEvent): void {
    for (const handler of this.getOrderedVRHandlers()) {
      if (handler.handleSqueezeEnd && handler.handleSqueezeEnd(event)) {
        return;
      }
    }
  }

  private handleSelectStart(event: XRSqueezeEvent): void {
    for (const handler of this.getOrderedVRHandlers()) {
      if (handler.handleSelectStart && handler.handleSelectStart(event)) {
        return;
      }
    }
  }

  private handleSelect(event: XRSqueezeEvent): void {
    for (const handler of this.getOrderedVRHandlers()) {
      if (handler.handleSelect && handler.handleSelect(event)) {
        return;
      }
    }
  }

  private handleSelectEnd(event: XRSqueezeEvent): void {
    for (const handler of this.getOrderedVRHandlers()) {
      if (handler.handleSelectEnd && handler.handleSelectEnd(event)) {
        return;
      }
    }
  }

  private findVRTargetAtRay(origin: THREE.Vector3, direction: THREE.Vector3): { type: 'grabbable' | 'interactable'; actor: any; rayHit: any } | null {
    const world = this.getWorld();
    if (!world) return null;

    // 1) Try physics-based hits for interactables (also gives us hit data)
    const physicsEngine = world.gameLoop?.physicsEngine;
    const hitResults = physicsEngine?.raycastAll({
      origin,
      direction,
      maxDistance: 10,
      collisionProfile: null,
      ignoredRootNodes: [this],
    }) ?? [];

    // Prefer the closest grabbable among hits if any component exists on the actor
    let bestGrabbable: { actor: SceneNode; distance: number } | null = null;
    for (const hit of hitResults) {
      const actor = hit.hitNode?.getRoot() ?? null;
      if (!actor) continue;
      const comp = actor?.getNode(VRGrabbableNode);
      if (comp) {
        const dist = hit.distance;
        if (!bestGrabbable || dist < bestGrabbable.distance) {
          bestGrabbable = { actor, distance: dist };
        }
      }
    }
    if (bestGrabbable) {
      // Recompute rayHit for the chosen actor by using the first hit that matches it
      const rayHit = hitResults.find(h => (h.hitNode?.getRoot() ?? null) === bestGrabbable!.actor) ?? hitResults[0];
      return { type: 'grabbable', actor: bestGrabbable.actor, rayHit };
    }

    // 2) Otherwise, return closest interactable in range
    for (const hit of hitResults) {
      const actor = hit.hitNode?.getRoot() ?? null;
      const comp = actor?.getNode(VRInteractableNode) as VRInteractableNode | null;
      if (!comp) continue;
      const interactionRange = comp.getVRInteractionRange();
      if (origin.distanceTo(hit.hitLocation) <= interactionRange) {
        return { type: 'interactable', actor, rayHit: hit };
      }
    }

    return null;
  }

  /**
   * Get the current controller velocity estimate for a hand, in metres per second, if available
   */
  public getControllerVelocity(hand: 'left' | 'right'): THREE.Vector3 | null {
    return this.controllerVelocities.get(hand) ?? null;
  }

  private updateControllerVelocities(deltaTime: number): void {
    if (!this.xrRenderer?.xr.isPresenting || deltaTime <= 0) return;
    const frame = this.xrRenderer.xr.getFrame();
    const referenceSpace = this.xrRenderer.xr.getReferenceSpace();
    if (!frame || !referenceSpace) return;
    for (const hand of ['left','right'] as const) {
      const controller = this.getControllerByHand(hand);
      if (!controller?.inputSource.gripSpace) continue;
      const gripPose = frame.getPose(controller.inputSource.gripSpace, referenceSpace);
      if (!gripPose) continue;
      const currentPosition = new THREE.Vector3(
        gripPose.transform.position.x,
        gripPose.transform.position.y,
        gripPose.transform.position.z
      );
      const previousPosition = this.previousControllerPositions.get(hand);
      if (previousPosition) {
        const velocity = currentPosition.clone().sub(previousPosition).divideScalar(deltaTime);
        this.controllerVelocities.set(hand, velocity);
      }
      this.previousControllerPositions.set(hand, currentPosition.clone());
    }
  }

  public override destroy(options?: { forceDispose?: boolean }): void {
    // Clean up attachments
    for (const hand of ['left', 'right'] as const) {
      const grabComps = this.getNodes(THREE.Object3D as any) as any[];
      const detacher = grabComps.find(c => typeof (c as any).detachActorFromHand === 'function');
      if (detacher) (detacher as any).detachActorFromHand(hand);
    }
    super.destroy(options);
  }
}
