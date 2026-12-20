import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { VehicleGamePlayer } from './player.js';

/**
 * Base vehicle class that provides common vehicle functionality.
 * Uses CharacterPawn as base class for standardized pawn initialization.
 *
 * Key points:
 * - Handles camera setup with follow node for smooth third-person view
 * - Manages player interaction (enter/exit vehicle with proximity detection)
 * - Provides E key input handler for vehicle exit
 * - Calculates safe exit position when player leaves vehicle
 * - Automatically switches possession between player and vehicle
 *
 */
export abstract class BaseVehicle extends ENGINE.CharacterPawn {
  protected readonly interactionDistance = 5;
  protected nearbyPlayer: VehicleGamePlayer | null = null;
  protected enteredPlayer: VehicleGamePlayer | null = null;

  @ENGINE.property({ hidden: true })
  protected vehicleMovement: ENGINE.VehicleMovementNode | null = null;

  /**
   * Gets the vehicle movement node if available.
   * Subclasses should set this in createMovementNode().
   */
  public getVehicleMovement(): ENGINE.VehicleMovementNode | null {
    return this.vehicleMovement;
  }

  public override initialize(options?: ENGINE.CharacterPawnOptions): void {
    // Compound physics: the node owns the Dynamic chassis body; child meshes contribute colliders.
    // Must use Vehicle profile — CharacterPawn defaults to Character, which ignores other Pawns
    // (no character↔vehicle blocking) and is wrong for a wheeled Dynamic body.
    super.initialize({
      ...options,
      physicsOptions: {
        enabled: true,
        motionType: ENGINE.PhysicsMotionType.Dynamic,
        collisionProfile: ENGINE.DefaultCollisionProfile.Vehicle,
        generateCollisionEvents: true,
      },
    });
  }

  /**
   * Creates the root node for the vehicle.
   * Subclasses must override this to provide their specific collision geometry.
   */
  // eslint-disable-next-line custom/require-super-call -- subclasses must supply the collision; the character capsule does not apply to vehicles
  protected override createCollision(): ENGINE.SceneNode | null {
    // Subclasses must override - this should not be called directly
    throw new Error('Subclasses must override createCollision()');
  }

  /**
   * Creates the movement node for the vehicle.
   * Subclasses must override this to provide VehicleMovementNode.
   */
  // eslint-disable-next-line custom/require-super-call -- subclasses must supply the movement node; the character movement does not apply to vehicles
  protected override createMovementNode(): ENGINE.BasePawnMovementNode {
    // Subclasses must override - this should not be called directly
    throw new Error('Subclasses must override createMovementNode()');
  }

  /**
   * Sets up the camera with follow node for smooth third-person view.
   * Creates and returns the camera to be used by the player controller.
   */
  // eslint-disable-next-line custom/require-super-call -- this pawn builds its own camera rig instead of the default third-person camera
  protected override setupCamera(): THREE.Camera {
    // create a follow node for smooth camera movement
    const followNode = ENGINE.FollowNode.create({
      name: 'FollowNode',
      positionOffset: new THREE.Vector3(0, 4, 10),
      positionDamping: 0.02,
      lookAtOffset: new THREE.Vector3(0, 0, 0),
      target: this,
      useCameraLookAtConvention: true,
    });
    this.add(followNode);

    // create a camera and add it to the follow node
    const camera = new THREE.PerspectiveCamera(ENGINE.CAMERA_FOV, 1, ENGINE.CAMERA_NEAR, ENGINE.CAMERA_FAR);
    camera.name = 'Camera';
    followNode.add(camera);

    return camera;
  }

  /**
   * Vehicles don't use character animation.
   */
  // eslint-disable-next-line custom/require-super-call -- this pawn supplies its own animation setup instead of the default character animation
  protected override setupAnimationNode(): ENGINE.AnimationStateMachineNode | null {
    return null;
  }

  /**
   * Subclasses handle their own visual nodes (chassis, wheels, etc.)
   */
  // eslint-disable-next-line custom/require-super-call -- this pawn supplies its own visual instead of the default character mesh
  protected override setupVisualNode(): ENGINE.SceneNode | null {
    return null;
  }

  public override beginPlay(): boolean {
    if (!super.beginPlay()) {
      return false;
    }
    this.setupVicinityCheck();

    return true;
  }

  protected setupVicinityCheck(): void {
    // Check every frame for nearby players using tick delegate
    this.onTickPostPhysics.add(() => {
      this.checkForNearbyPlayer();
    });
  }

  protected checkForNearbyPlayer(): void {
    const players = this.getWorld()!.getNodes(VehicleGamePlayer);

    let foundNearbyPlayer = false;
    for (const player of players) {
      const distance = this.position.distanceTo(player.position);
      if (distance <= this.interactionDistance) {
        this.nearbyPlayer = player;
        foundNearbyPlayer = true;
        break;
      }
    }

    if (!foundNearbyPlayer) {
      this.nearbyPlayer = null;
    }
  }

  public canBeEntered(): boolean {
    return this.nearbyPlayer !== null;
  }

  public getNearbyPlayer(): ENGINE.Pawn | null {
    return this.nearbyPlayer;
  }

  /** Called by VehicleGamePlayerController when the flip key (F) is pressed. */
  public flipVehicle(): void {
    this.vehicleMovement?.flipVehicle(false);
  }

  public setEnteredPlayer(player: VehicleGamePlayer | null): void {
    this.enteredPlayer = player;
  }

  public onPlayerEntered(): void {
    if (!this.enteredPlayer) return;
    // Only the root node has physics, do not propagate to children
    this.enteredPlayer.setPhysicsEnabled(false, false);
  }

  /** Called by VehicleGamePlayerController when the exit key (E) is pressed while inside the vehicle. */
  public exitVehicle(): void {
    if (!this.enteredPlayer) return;

    // Calculate exit position (to the side of the vehicle)
    const exitPosition = this.calculateExitPosition();

    // Get the current player controller
    const controller = this.getController();

    if (controller) {
      // Move player to exit position
      this.enteredPlayer.position.copy(exitPosition);

      // Make player face the same direction as the vehicle (yaw only)
      // Get vehicle's forward direction vector (accounts for all rotations)
      const vehicleForward = this.forwardDirection();
      // Flatten to XZ plane to extract yaw only
      vehicleForward.y = 0;
      vehicleForward.normalize();
      // Calculate yaw from forward direction, rotated 180 degrees
      const yaw = Math.atan2(vehicleForward.x, vehicleForward.z) + Math.PI;
      // Set player rotation to match vehicle's heading direction
      this.enteredPlayer.rotation.x = 0;
      this.enteredPlayer.rotation.z = 0;
      this.enteredPlayer.rotation.y = yaw;

      // Restore player visibility and physics
      this.enteredPlayer.visible = true;
      // Only the root node has physics, do not propagate to children
      this.enteredPlayer.setPhysicsEnabled(true, false);

      // Switch possession back to player
      controller.unpossess();
      controller.possess(this.enteredPlayer);

      // Clear entered player reference
      this.enteredPlayer = null;
    }
  }

  protected calculateExitPosition(): THREE.Vector3 {
    // Calculate a position to the right side of the vehicle
    const vehiclePosition = this.position.clone();
    const vehicleRotation = this.rotation;

    // Create a vector pointing to the right of the vehicle
    const rightVector = new THREE.Vector3(1, 0, 0);
    rightVector.applyEuler(vehicleRotation);

    // Position the player 2 units to the right and slightly forward
    const exitOffset = rightVector.multiplyScalar(2);
    exitOffset.y = 1; // Raise slightly above ground

    return vehiclePosition.add(exitOffset);
  }
}
