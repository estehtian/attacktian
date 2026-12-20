import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { BaseVehicle } from './base-vehicle.js';

/**
 * A simple vehicle with a box geometry.
 * Uses CharacterPawn pattern via BaseVehicle for standardized initialization.
 *
 * Key points:
 * - Movement parameters configured in createVehicleMovementNode
 * - No node is persisted (root is transient) in order to support recreating all the nodes in code (which is desired)
 * - Rely on the builtin feature to create the wheel mesh (createWheelMeshes = true), no need to create them manually
 * - All decorative meshes have physics disabled won't mess with the handling
 * - Find the tail light meshes after initialization so it works with deserialized node
 * - Rely on the base vehicle class to handle the camera and player interaction
 */
@ENGINE.GameClass()
export class PrimitiveVehicle extends BaseVehicle {
  private tailLightNodes: ENGINE.MeshNode[] = [];

  // eslint-disable-next-line custom/require-super-call -- this pawn supplies its own collision instead of the default character capsule
  protected override createCollision(): ENGINE.SceneNode {
    // Create chassis mesh with physics
    const collision = ENGINE.MeshNode.create({
      name: 'chassis',
      geometry: new THREE.BoxGeometry(2, 1, 4),
      material: new THREE.MeshStandardMaterial({
        color: 0x4444FF,
        roughness: 0.7,
        metalness: 0.3,
      }),
      physicsOptions: {
        enabled: true,
        contributeToParentCollider: true
      },
      castShadow: true,
    });
    return collision;
  }

  // eslint-disable-next-line custom/require-super-call -- this pawn supplies its own movement node instead of the default character movement
  protected override createMovementNode(): ENGINE.BasePawnMovementNode {
    const vehicleMovement = PrimitiveVehicle.createVehicleMovementNode();
    this.vehicleMovement = vehicleMovement;
    return vehicleMovement;
  }

  // eslint-disable-next-line custom/require-super-call -- this pawn supplies its own visual instead of the default character mesh
  protected override setupVisualNode(): ENGINE.SceneNode | null {
    // Add decorative meshes to the root node
    PrimitiveVehicle.createDecorativeMeshes(this.getNode(ENGINE.MeshNode)!);
    return null;
  }

  public override beginPlay(): boolean {
    if (!super.beginPlay()) {
      return false;
    }
    // Find tail light nodes for brake light updates
    this.tailLightNodes = this.getNodes(ENGINE.MeshNode)
      .filter((node) => node.name.includes('_taillight'));

    return true;
  }

  public override tickPrePhysics(deltaTime: number): void {
    super.tickPrePhysics(deltaTime);
    this.updateBrakeLights();
  }

  private updateBrakeLights(): void {
    if (!this.vehicleMovement || this.tailLightNodes.length === 0) return;

    const inputState = this.vehicleMovement.getInputState();
    const isBraking = inputState.brakeInput > 0;

    for (const tailLightNode of this.tailLightNodes) {
      const material = tailLightNode.material;
      if (material instanceof THREE.MeshStandardMaterial) {
        if (isBraking) {
          material.color.setHex(0xFF0000);
        } else {
          material.color.setHex(0xFFFFFF);
        }
      }
    }
  }

  static createDecorativeMeshes(rootNode: ENGINE.MeshNode): void {
    // Add windshield
    const windshieldNode = ENGINE.MeshNode.create({
      geometry: new THREE.BoxGeometry(1.8, 1.8, 0.1),
      material: new THREE.MeshStandardMaterial({
        color: 0x87CEEB,
        transparent: true,
        opacity: 0.5,
        roughness: 0.1,
        metalness: 0.1,
      }),
      physicsOptions: {
        enabled: false,
      }
    });
    windshieldNode.position.set(0, 0.4, -1.5);
    windshieldNode.rotation.x = Math.PI / 8; // Slight tilt
    windshieldNode.name = 'windshield';
    rootNode.add(windshieldNode);

    // Add left headlight
    const leftHeadlightNode = ENGINE.MeshNode.create({
      geometry: new THREE.CylinderGeometry(0.15, 0.15, 0.1, 8),
      material: new THREE.MeshStandardMaterial({
        color: 0xFFFFFF,
        emissive: 0xFFFFAA,
        emissiveIntensity: 0.3,
      }),
      physicsOptions: {
        enabled: false,
      }
    });
    leftHeadlightNode.position.set(-0.7, 0.1, -2.05);
    leftHeadlightNode.rotation.z = Math.PI / 2;
    leftHeadlightNode.name = 'left_headlight';
    rootNode.add(leftHeadlightNode);

    // Add right headlight
    const rightHeadlightNode = ENGINE.MeshNode.create({
      geometry: new THREE.CylinderGeometry(0.15, 0.15, 0.1, 8),
      material: new THREE.MeshStandardMaterial({
        color: 0xFFFFFF,
        emissive: 0xFFFFAA,
        emissiveIntensity: 0.3,
      }),
      physicsOptions: {
        enabled: false,
      }
    });
    rightHeadlightNode.position.set(0.7, 0.1, -2.05);
    rightHeadlightNode.rotation.z = Math.PI / 2;
    rightHeadlightNode.name = 'right_headlight';
    rootNode.add(rightHeadlightNode);

    // Add left tail light
    const leftTaillightMaterial = new THREE.MeshStandardMaterial({
      color: 0xFF0000,
      emissive: 0x440000,
      emissiveIntensity: 0.2,
    });
    const leftTaillightNode = ENGINE.MeshNode.create({
      geometry: new THREE.CylinderGeometry(0.1, 0.1, 0.1, 8),
      material: leftTaillightMaterial,
      physicsOptions: {
        enabled: false,
      }
    });
    leftTaillightNode.position.set(-0.7, 0.1, 2.05);
    leftTaillightNode.rotation.z = Math.PI / 2;
    leftTaillightNode.name = 'left_taillight';
    rootNode.add(leftTaillightNode);

    // Add right tail light
    const rightTaillightMaterial = new THREE.MeshStandardMaterial({
      color: 0xFF0000,
      emissive: 0x440000,
      emissiveIntensity: 0.2,
    });
    const rightTaillightNode = ENGINE.MeshNode.create({
      geometry: new THREE.CylinderGeometry(0.1, 0.1, 0.1, 8),
      material: rightTaillightMaterial,
      physicsOptions: {
        enabled: false,
      }
    });
    rightTaillightNode.position.set(0.7, 0.1, 2.05);
    rightTaillightNode.rotation.z = Math.PI / 2;
    rightTaillightNode.name = 'right_taillight';
    rootNode.add(rightTaillightNode);
  }

  static createVehicleMovementNode(): ENGINE.VehicleMovementNode {
    const wheelBaseWidth = 2.6;
    const wheelBaseLength = 3.0;
    const wheelBaseHeight = 0;
    const suspensionRestLength = 0.6;
    const wheelRadius = 0.5;
    const wheelWidth = 0.4;
    const suspensionStiffness = 20;
    const suspensionCompression = 0.83;
    const suspensionRelaxation = 0.88;
    const maxSuspensionForce = 6000.0;
    const maxSuspensionTravel = 5.0;
    const sideFrictionStiffness = 2;
    const frictionSlip = 8;

    const options = {
      maxEnginePower: 35,
      maxSteeringAngle: Math.PI / 6, // 30 degrees
      maxBrakeForce: 1,
      engineResponseRate: 8.0,
      steeringResponseRate: 12.0,
      brakeResponseRate: 15.0,
      createWheelMeshes: true,
      wheelMaterialColor: 0x333333,
      autoBreakWhenNotPossessed: 1,
      autoStopBreak: 0.5,
      wheels: [
        // Default 4-wheel configuration
        {
          position: new THREE.Vector3(-wheelBaseWidth / 2, wheelBaseHeight, -wheelBaseLength / 2), // Front left
          radius: wheelRadius,
          width: wheelWidth,
          canSteer: true,
          isPowered: false,
          canBrake: true,
          suspensionRestLength,
          suspensionStiffness,
          suspensionCompression,
          suspensionRelaxation,
          maxSuspensionForce,
          maxSuspensionTravel,
          sideFrictionStiffness,
          frictionSlip,
        },
        {
          position: new THREE.Vector3(wheelBaseWidth / 2, wheelBaseHeight, -wheelBaseLength / 2), // Front right
          radius: wheelRadius,
          width: wheelWidth,
          canSteer: true,
          isPowered: false,
          canBrake: true,
          suspensionRestLength,
          suspensionStiffness,
          suspensionCompression,
          suspensionRelaxation,
          maxSuspensionForce,
          maxSuspensionTravel,
          sideFrictionStiffness,
          frictionSlip,
        },
        {
          position: new THREE.Vector3(-wheelBaseWidth / 2, wheelBaseHeight, wheelBaseLength / 2), // Rear left
          radius: wheelRadius,
          width: wheelWidth,
          canSteer: false,
          isPowered: true,
          canBrake: true,
          suspensionRestLength,
          suspensionStiffness,
          suspensionCompression,
          suspensionRelaxation,
          maxSuspensionForce,
          maxSuspensionTravel,
          sideFrictionStiffness,
          frictionSlip,
        },
        {
          position: new THREE.Vector3(wheelBaseWidth / 2, wheelBaseHeight, wheelBaseLength / 2), // Rear right
          radius: wheelRadius,
          width: wheelWidth,
          canSteer: false,
          isPowered: true,
          canBrake: true,
          suspensionRestLength,
          suspensionStiffness,
          suspensionCompression,
          suspensionRelaxation,
          maxSuspensionForce,
          maxSuspensionTravel,
          sideFrictionStiffness,
          frictionSlip,
        },
      ],
    };

    return ENGINE.VehicleMovementNode.create(options);
  }
}
