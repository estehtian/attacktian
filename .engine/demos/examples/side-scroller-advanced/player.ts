import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { CAMERA_SETTINGS, GAME_CONFIG, PLAYER_MOVEMENT } from './const.js';

// ============================================================================
// PLAYER PAWN
// ============================================================================

// The advanced side-scroller player pawn class using DefaultHumanoidPawn as base.
@ENGINE.GameClass()
export class AdvancedSideScrollerPlayer extends ENGINE.CharacterPawn {
  // eslint-disable-next-line custom/require-super-call -- this pawn supplies its own movement node instead of the default character movement
  protected override createMovementNode(): ENGINE.BasePawnMovementNode {
    // Create directional movement node for side-scrolling
    return ENGINE.DirectionalCharacterMovementNode.create({
      name: 'MovementNode',
      direction: ENGINE.CharacterMovementDirection.LeftRight, // Move left and right
      autoMove: false, // Player controls movement manually
      jumpSpeed: PLAYER_MOVEMENT.JUMP_SPEED,
      maxSpeed: PLAYER_MOVEMENT.MAX_SPEED,
      maxMidAirJumps: PLAYER_MOVEMENT.MAX_MID_AIR_JUMPS, // Allow double jump
      // Physics and movement settings for platformer feel
      accelerationLambda: PLAYER_MOVEMENT.ACCELERATION_LAMBDA,
      decelerationLambda: PLAYER_MOVEMENT.DECELERATION_LAMBDA,
      midAirAccelerationLambda: PLAYER_MOVEMENT.MID_AIR_ACCELERATION_LAMBDA,
      midAirDecelerationLambda: PLAYER_MOVEMENT.MID_AIR_DECELERATION_LAMBDA,
    });
  }

  // eslint-disable-next-line custom/require-super-call -- this pawn builds its own camera rig instead of the default third-person camera
  protected override setupCamera(): THREE.Camera {
    // Create camera node for side-scrolling perspective
    const camera = new THREE.PerspectiveCamera(
      CAMERA_SETTINGS.FOV,
      1,
      CAMERA_SETTINGS.NEAR,
      CAMERA_SETTINGS.FAR
    );
    camera.name = 'Camera';

    // Position camera for side-scrolling view
    camera.position.set(
      CAMERA_SETTINGS.POSITION.x,
      CAMERA_SETTINGS.POSITION.y,
      CAMERA_SETTINGS.POSITION.z
    );
    camera.lookAt(0, 0, 0);
    this.add(camera);
    return camera;
  }

  protected override createCollision(): ENGINE.SceneNode | null {
    // Get base capsule from CharacterPawn and configure for side-scroller
    const collision = super.createCollision() as ENGINE.MeshNode | null;
    if (!collision) {
      return null;
    }
    // Apply side-scroller specific scale
    const scale = GAME_CONFIG.CHARACTER_SCALE;
    collision.scale.set(scale, scale, scale);
    return collision;
  }

  // eslint-disable-next-line custom/require-super-call -- this pawn supplies its own visual instead of the default character mesh
  protected override setupVisualNode(): ENGINE.SceneNode | null {
    // Create mesh node with side-scroller specific orientation
    const meshNode = ENGINE.ModelMeshNode.create({
      name: 'MeshNode',
      modelUrl: ENGINE.DEFAULT_CHARACTER_MODEL_URL,
      scale: new THREE.Vector3(1, 1, 1),
      rotation: new THREE.Euler(0, Math.PI / 2, 0), // Default facing right
      position: new THREE.Vector3(0, -ENGINE.CHARACTER_HEIGHT / 2, 0),
      physicsOptions: {
        enabled: false,
      },
      castShadow: true,
    });
    this.add(meshNode);
    return meshNode;
  }

  public override beginPlay(): boolean {
    if (!super.beginPlay()) {
      return false;
    }
    // Add character stats node for health management
    this.add(
      ENGINE.CharacterStatsNode.create({
        maxHealth: 100,
        healthRegen: 0, // No auto-regeneration in this game
      })
    );

    return true;
  }

  protected override getAnimationParameters(): Record<string, any> {
    const parentParams = super.getAnimationParameters();

    // Re-map animation parameters for side-scroller: left/right velocity drives the
    // "forward" blend weight so the Run animation plays instead of StrafeLeft/StrafeRight.
    const movementNode = this.movementNode;
    if (
      !(movementNode instanceof ENGINE.DirectionalCharacterMovementNode)
    ) {
      return parentParams;
    }

    const { right } = movementNode.getVelocities();
    const grounded = movementNode.isGrounded;
    const speed = Math.abs(right);

    return {
      ...parentParams,
      isRunning: speed > 2,
      isJumping: !grounded,
      forward: speed > 0.01 ? speed : 0,
      back: 0,
      right: 0,
      left: 0,
    };
  }

  public override tickPrePhysics(deltaTime: number): void {
    super.tickPrePhysics(deltaTime);

    // Update mesh orientation based on movement direction
    const movementNode = this.movementNode;
    if (movementNode instanceof ENGINE.DirectionalCharacterMovementNode) {
      const velocity = movementNode.getVelocities();
      if (velocity.right > 0.1) {
      // Moving right - face right (90 degrees)
        this.visualNode?.rotation.set(0, Math.PI / 2, 0);
      } else if (velocity.right < -0.1) {
      // Moving left - face left (-90 degrees)
        this.visualNode?.rotation.set(0, -Math.PI / 2, 0);
      }
    }
  }
}
