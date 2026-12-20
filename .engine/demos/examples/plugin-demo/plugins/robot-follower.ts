import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

class FloatingRobot extends ENGINE.SceneNode {
  constructor() {
    super();
    this.isRoot = true;
  }

  private elapsedTime: number = 0;
  private targetPosition: THREE.Vector3 = new THREE.Vector3();
  private currentVelocity: THREE.Vector3 = new THREE.Vector3();
  private smoothedTargetPosition: THREE.Vector3 | null = null;
  private followDistance: number = 3;
  private followHeight: number = 1.5;
  private maxSpeed: number = 4;
  private deceleration: number = 12;
  private hoverAmplitude: number = 0.2;
  private hoverSpeed: number = 1.5;
  private deadZone: number = 0.5;
  private playerPositionSmoothing: number = 0.1;
  private velocitySmoothing: number = 0.15;

  // Robot node references
  private leftEye!: ENGINE.MeshNode;
  private rightEye!: ENGINE.MeshNode;
  private antennaTip!: ENGINE.MeshNode;

  public override initialize(options?: ENGINE.SceneNodeOptions): void {
    super.initialize(options);

    const mesh = ENGINE.MeshNode.create({
      name: 'RobotBody',
      geometry: new THREE.BoxGeometry(0.8, 0.6, 0.4),
      material: new THREE.MeshStandardMaterial({
        color: new THREE.Color(0.2, 0.4, 0.8),
        metalness: 0.7,
        roughness: 0.3,
        emissive: new THREE.Color(0.05, 0.1, 0.2)
      }),
      physicsOptions: { enabled: false }
    });
    mesh.castShadow = true;
    this.add(mesh);

    this.addRobotDetails();
  }

  private addRobotDetails(): void {
    // Add lower body (torso)
    const torso = ENGINE.MeshNode.create({
      name: 'Torso',
      geometry: new THREE.CylinderGeometry(0.5, 0.6, 0.8, 8),
      material: new THREE.MeshStandardMaterial({
        color: new THREE.Color(0.15, 0.3, 0.6),
        metalness: 0.6,
        roughness: 0.4,
        emissive: new THREE.Color(0.02, 0.05, 0.1)
      }),
      position: new THREE.Vector3(0, -0.7, 0),
      physicsOptions: { enabled: false }
    });

    // Add chest panel
    const chestPanel = ENGINE.MeshNode.create({
      name: 'ChestPanel',
      geometry: new THREE.BoxGeometry(0.6, 0.3, 0.05),
      material: new THREE.MeshStandardMaterial({
        color: new THREE.Color(0.8, 0.8, 0.9),
        metalness: 0.8,
        roughness: 0.2
      }),
      position: new THREE.Vector3(0, -0.6, 0.31),
      physicsOptions: { enabled: false }
    });

    // Add shoulder joints
    const leftShoulder = ENGINE.MeshNode.create({
      name: 'LeftShoulder',
      geometry: new THREE.SphereGeometry(0.15, 8, 8),
      material: new THREE.MeshStandardMaterial({
        color: new THREE.Color(0.3, 0.3, 0.3),
        metalness: 0.9,
        roughness: 0.1
      }),
      position: new THREE.Vector3(-0.6, 0, 0),
      physicsOptions: { enabled: false }
    });

    const rightShoulder = ENGINE.MeshNode.create({
      name: 'RightShoulder',
      geometry: new THREE.SphereGeometry(0.15, 8, 8),
      material: new THREE.MeshStandardMaterial({
        color: new THREE.Color(0.3, 0.3, 0.3),
        metalness: 0.9,
        roughness: 0.1
      }),
      position: new THREE.Vector3(0.6, 0, 0),
      physicsOptions: { enabled: false }
    });

    // Add simple arms
    const leftArm = ENGINE.MeshNode.create({
      name: 'LeftArm',
      geometry: new THREE.CylinderGeometry(0.08, 0.08, 0.6, 6),
      material: new THREE.MeshStandardMaterial({
        color: new THREE.Color(0.2, 0.4, 0.7),
        metalness: 0.7,
        roughness: 0.3
      }),
      position: new THREE.Vector3(-0.6, -0.4, 0),
      physicsOptions: { enabled: false }
    });

    const rightArm = ENGINE.MeshNode.create({
      name: 'RightArm',
      geometry: new THREE.CylinderGeometry(0.08, 0.08, 0.6, 6),
      material: new THREE.MeshStandardMaterial({
        color: new THREE.Color(0.2, 0.4, 0.7),
        metalness: 0.7,
        roughness: 0.3
      }),
      position: new THREE.Vector3(0.6, -0.4, 0),
      physicsOptions: { enabled: false }
    });

    // Add "eye" lights
    this.leftEye = ENGINE.MeshNode.create({
      name: 'LeftEye',
      geometry: new THREE.SphereGeometry(0.08, 8, 8),
      material: new THREE.MeshBasicMaterial({
        color: new THREE.Color(0, 1, 0),
        transparent: true,
        opacity: 0.8
      }),
      position: new THREE.Vector3(-0.2, 0.1, 0.21),
      physicsOptions: { enabled: false }
    });

    this.rightEye = ENGINE.MeshNode.create({
      name: 'RightEye',
      geometry: new THREE.SphereGeometry(0.08, 8, 8),
      material: new THREE.MeshBasicMaterial({
        color: new THREE.Color(0, 1, 0),
        transparent: true,
        opacity: 0.8
      }),
      position: new THREE.Vector3(0.2, 0.1, 0.21),
      physicsOptions: { enabled: false }
    });

    // Add antenna
    const antenna = ENGINE.MeshNode.create({
      name: 'Antenna',
      geometry: new THREE.CylinderGeometry(0.02, 0.02, 0.4, 6),
      material: new THREE.MeshStandardMaterial({
        color: new THREE.Color(0.8, 0.8, 0.8),
        metalness: 0.9,
        roughness: 0.1
      }),
      position: new THREE.Vector3(0, 0.5, 0),
      physicsOptions: { enabled: false }
    });

    // Add antenna tip
    this.antennaTip = ENGINE.MeshNode.create({
      name: 'AntennaTip',
      geometry: new THREE.SphereGeometry(0.06, 8, 8),
      material: new THREE.MeshBasicMaterial({
        color: new THREE.Color(1, 0.2, 0.2),
        transparent: true,
        opacity: 0.9
      }),
      position: new THREE.Vector3(0, 0.7, 0),
      physicsOptions: { enabled: false }
    });

    // Add all nodes to the robot
    this.add(
      torso, chestPanel, leftShoulder, rightShoulder, leftArm, rightArm,
      this.leftEye, this.rightEye, antenna, this.antennaTip
    );
  }

  public override tickPrePhysics(deltaTime: number): void {
    super.tickPrePhysics(deltaTime);
    this.elapsedTime += deltaTime;

    const world = this.getWorld();
    if (!world) return;

    // Find the player (Pawn)
    const player = world.getNode(ENGINE.Pawn);
    if (!player) return;

    const rawPlayerPosition = player.getWorldPosition();
    const currentPosition = this.getWorldPosition();

    // Calculate desired follow position (behind and to the side of player)
    const playerForward = new THREE.Vector3(0, 0, -1);
    const playerRight = new THREE.Vector3(1, 0, 0);

    // Try to get player's actual forward direction if possible
    const playerRotation = player.getWorldRotation();
    playerForward.applyEuler(playerRotation);
    playerRight.applyEuler(playerRotation);

    const desiredTargetPositio = rawPlayerPosition;
    desiredTargetPositio.addScaledVector(playerForward, -this.followDistance);
    desiredTargetPositio.addScaledVector(playerRight, -1);
    desiredTargetPositio.y += this.followHeight;

    if(this.smoothedTargetPosition) {
      this.smoothedTargetPosition.lerp(desiredTargetPositio, this.playerPositionSmoothing);
    } else {
      this.smoothedTargetPosition = desiredTargetPositio.clone();
    }

    // Position robot behind and slightly to the right of player
    this.targetPosition.copy(this.smoothedTargetPosition);

    // Add hovering motion (reduced amplitude for less jitter)
    const hoverOffset = Math.sin(this.elapsedTime * this.hoverSpeed) * this.hoverAmplitude;
    this.targetPosition.y += hoverOffset;

    // Calculate movement towards target
    const direction = this.targetPosition.clone().sub(currentPosition);
    const distance = direction.length();

    // Dead zone - don't move if we're close enough
    if (distance < this.deadZone) {
      // Apply strong deceleration when in dead zone
      this.currentVelocity.multiplyScalar(Math.max(0, 1 - this.deceleration * deltaTime));
    } else {
      direction.normalize();

      // Calculate target velocity with distance-based speed scaling
      const speedMultiplier = Math.min(1, (distance - this.deadZone) / this.followDistance);
      const targetSpeed = this.maxSpeed * speedMultiplier;
      const targetVelocity = direction.multiplyScalar(targetSpeed);

      // Smooth velocity changes to reduce jitter
      this.currentVelocity.lerp(targetVelocity, this.velocitySmoothing);
    }

    // Apply movement if velocity is significant
    if (this.currentVelocity.length() > 0.01) {
      const newPosition = currentPosition.clone().add(
        this.currentVelocity.clone().multiplyScalar(deltaTime)
      );

      this.setWorldPosition(newPosition);
    }

    // Rotate to face movement direction (with some banking)
    let lookDirection = playerForward.clone();
    if (this.currentVelocity.length() > 1) {
      lookDirection = this.currentVelocity.clone().normalize();
    }
    const targetRotation = new THREE.Euler();

    // Calculate banking based on horizontal movement (reduced for less dramatic effect)
    const bankAngle = this.currentVelocity.x * 0.15;

    // Look towards movement direction
    targetRotation.y = Math.atan2(lookDirection.x, lookDirection.z);
    targetRotation.z = -bankAngle;
    targetRotation.x = lookDirection.y * 0.1; // Reduced pitch

    // Convert to quaternions for smooth interpolation
    const currentQuat = new THREE.Quaternion().setFromEuler(this.getWorldRotation());
    const targetQuat = new THREE.Quaternion().setFromEuler(targetRotation);

    // Slerp for smooth rotation
    const rotationSpeed = 2 * deltaTime; // Slower rotation
    const smoothQuat = currentQuat.slerp(targetQuat, rotationSpeed);

    this.setWorldRotation(new THREE.Euler().setFromQuaternion(smoothQuat));

    // Animate the eyes (blinking effect)
    const blinkTime = Math.sin(this.elapsedTime * 3) > 0.8 ? 0.3 : 0.8;
    (this.leftEye.material as THREE.MeshBasicMaterial).opacity = blinkTime;
    (this.rightEye.material as THREE.MeshBasicMaterial).opacity = blinkTime;

    // Pulse the antenna tip
    const pulse = 0.5 + 0.5 * Math.sin(this.elapsedTime * 4);
    (this.antennaTip.material as THREE.MeshBasicMaterial).opacity = pulse;
  }
}

export default class RobotFollowerPlugin implements ENGINE.IPlugin {
  private pluginNodes: ENGINE.SceneNode[] = [];

  public async init(world: ENGINE.World, previousState?: any): Promise<boolean> {
    // Find player position to spawn robot nearby
    const player = world.getNode(ENGINE.Pawn);
    const spawnPosition = player ?
      player.getWorldPosition().clone().add(new THREE.Vector3(2, 2, 2)) :
      new THREE.Vector3(2, 2, -1);

    this.pluginNodes.push(
      FloatingRobot.create({
        position: spawnPosition,
      })
    );
    world.add(...this.pluginNodes);
    return true;
  }

  public async dispose(): Promise<void> {
    this.pluginNodes.forEach((node) => {
      node.destroy();
    });
    this.pluginNodes = [];
    return Promise.resolve();
  }

  public saveState(): any {
    return {};
  }
}
