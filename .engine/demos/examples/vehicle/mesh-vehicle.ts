import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { BaseVehicle } from './base-vehicle.js';

const IDENTITY_QUATERNION = new THREE.Quaternion();
const LEFT_WHEEL_FLIP_QUATERNION = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);

/**
 * A vehicle that uses a 3D mesh model for visual representation.
 * Uses CharacterPawn pattern via BaseVehicle for standardized initialization.
 *
 * Key points:
 * - Uses invisible collision box for physics simulation (separate from visual mesh)
 * - Loads GLB model for visual representation via GLTFMeshNode
 * - Movement parameters configured in createVehicleMovementNode
 * - No node is persisted (root is transient) in order to support recreating all the nodes in code (which is desired)
 * - Do not create the builtin wheel mesh since the GLB models are used instead (createWheelMeshes = false)
 * - Visual mesh is positioned and scaled to match collision box
 * - Wheel mesh transforms are updated using the onWheelUpdated delegate
 *
 */
@ENGINE.GameClass()
export class MeshVehicle extends BaseVehicle {
  private wheelMeshes: ENGINE.ModelMeshNode[] = [];

  // eslint-disable-next-line custom/require-super-call -- this pawn supplies its own collision instead of the default character capsule
  protected override createCollision(): ENGINE.SceneNode | null {
    // the root node is only used for collision and physics simulation
    const collision = ENGINE.MeshNode.create({
      name: 'Collision',
      geometry: new THREE.BoxGeometry(2.77, 1.79, 5.75),
      selfHidden: true,
      physicsOptions: {
        enabled: true,
        contributeToParentCollider: true
      },
    });
    return collision;
  }

  // eslint-disable-next-line custom/require-super-call -- this pawn supplies its own movement node instead of the default character movement
  protected override createMovementNode(): ENGINE.BasePawnMovementNode {
    const vehicleMovement = MeshVehicle.createVehicleMovementNode();
    this.vehicleMovement = vehicleMovement;
    return vehicleMovement;
  }

  // eslint-disable-next-line custom/require-super-call -- this pawn supplies its own visual instead of the default character mesh
  protected override setupVisualNode(): ENGINE.SceneNode | null {
    const chassisNode = ENGINE.ModelMeshNode.create({
      name: 'Chassis',
      modelUrl: '@engine/assets/dev/models/Vehicles/cyberTruck/chassis.glb',
      position: new THREE.Vector3(0, 0, -0.75),
      material: new THREE.MeshStandardMaterial({
        color: 0x4444FF,
        roughness: 0.7,
        metalness: 0.3,
      }),
      physicsOptions: {
        enabled: false,
      }
    });
    chassisNode.castShadow = true;
    chassisNode.name = 'chassis';
    this.add(chassisNode);

    // Create wheel meshes
    this.wheelMeshes = [];
    for (let i = 0; i < 4; i++) {
      const wheelNode = ENGINE.ModelMeshNode.create({
        name: `Wheel_${i}`,
        modelUrl: '@engine/assets/dev/models/Vehicles/cyberTruck/wheel.glb',
        material: new THREE.MeshStandardMaterial({
          color: 0x44FF44,
          roughness: 0.7,
          metalness: 0.3,
        }),
        physicsOptions: {
          enabled: false,
        }
      });
      wheelNode.castShadow = true;
      this.wheelMeshes.push(wheelNode);

      // Rest-pose default so the wheel sits at its wheel slot before physics starts driving it
      // via onWheelUpdated (e.g. when viewed unplayed in the editor). Same transform logic as
      // the live update below, just fed the configured slot instead of a physics-driven state.
      const wheelConfig = this.vehicleMovement?.wheels[i];
      if (wheelConfig) {
        this.applyWheelTransform(wheelNode, i, wheelConfig.position, IDENTITY_QUATERNION);
      }
    }
    this.add(...this.wheelMeshes);

    return chassisNode;
  }

  public override beginPlay(): boolean {
    if (!super.beginPlay()) {
      return false;
    }
    // Set up wheel update callback after all nodes are initialized
    if (this.vehicleMovement) {
      this.vehicleMovement.onWheelUpdated.add((node, wheelIndex, wheelState) => {
        const wheelMesh = this.wheelMeshes[wheelIndex];
        if (!wheelMesh) return true;
        this.applyWheelTransform(wheelMesh, wheelIndex, wheelState.relativePosition, wheelState.relativeQuaternion);
      });
    }

    return true;
  }

  /** Left-side wheel GLB models (indices 0/2) are mirrored 180 degrees around Y to reuse the same model as the right side. */
  private applyWheelTransform(
    wheelMesh: ENGINE.ModelMeshNode,
    wheelIndex: number,
    relativePosition: THREE.Vector3,
    relativeQuaternion: THREE.Quaternion
  ): void {
    wheelMesh.position.copy(relativePosition);
    wheelMesh.quaternion.copy(relativeQuaternion);

    if (wheelIndex === 0 || wheelIndex === 2) {
      wheelMesh.quaternion.multiplyQuaternions(wheelMesh.quaternion, LEFT_WHEEL_FLIP_QUATERNION);
    }
  }

  static createVehicleMovementNode(): ENGINE.VehicleMovementNode {
    const wheelBaseWidth = 3.2;
    const wheelBaseLength = 3.8;
    const wheelBaseHeight = -0.5;
    const wheelRadius = 0.55;
    const suspensionRestLength = 0.8;
    const wheelWidth = 0.53;
    const suspensionStiffness = 20;
    const suspensionCompression = 1.83;
    const suspensionRelaxation = 1.88;
    const sideFrictionStiffness = 2;
    const frictionSlip = 50;

    // Create vehicle movement node
    const vehicleMovement = ENGINE.VehicleMovementNode.create({
      createWheelMeshes: false,
      maxEnginePower: 100,
      maxBrakeForce: 1.5,
      maxSteeringAngle: Math.PI / 6, // 30 degrees
      engineResponseRate: 8.0,
      steeringResponseRate: 12.0,
      brakeResponseRate: 15.0,
      wheelMaterialColor: 0x333333,
      autoBreakWhenNotPossessed: 1,
      autoStopBreak: 1,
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
          sideFrictionStiffness,
          frictionSlip,
        },
      ],
    });
    return vehicleMovement;
  }
}
