import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

/**
 * Interactable cylinder that shoots a ball upward when selected
 */
export class VRInteractableCylinder extends ENGINE.PrimitiveNode {
  constructor() {
    super();
    this.isRoot = true;
  }

  @ENGINE.property()
  private meshNode!: ENGINE.MeshNode;

  public override initialize(options?: ENGINE.PrimitiveNodeOptions): void {
    super.initialize({
      ...options,
      physicsOptions: {
        enabled: true,
        motionType: ENGINE.PhysicsMotionType.Static,
        generateCollisionEvents: false,
        ...options?.physicsOptions,
      },
      children: [ENGINE.MeshNode.create({
        name: 'CylinderMesh',
        geometry: new THREE.CylinderGeometry(0.25, 0.25, 0.5, 24),
        material: new THREE.MeshStandardMaterial({
          color: 0x33aaee,
          roughness: 0.4,
          metalness: 0.2
        }),
        physicsOptions: {
          enabled: true,
          contributeToParentCollider: true,
        }
      })],
    });

    this.meshNode = this.getNode(ENGINE.MeshNode)!;

    const interactable = ENGINE.VRInteractableNode.create({
      name: 'Interactable',
      vrInteractionRange: 6
    });
    this.meshNode.add(interactable);
  }

  public override beginPlay(): boolean {
    if (!super.beginPlay()) {
      return false;
    }
    this.getNode(ENGINE.VRInteractableNode)?.onInteract.add(this.onVRInteract.bind(this));

    return true;
  }

  public onVRInteract(hand: 'left' | 'right'): boolean {
    // Spawn a small sphere and launch it upward
    const world = this.getWorld();
    if (!world) return false;

    const spawnPos = this.getWorldPosition(new THREE.Vector3());
    spawnPos.y += 0.4;

    const ball = ENGINE.PrimitiveNode.create({
      isRoot: true,
      physicsOptions: {
        enabled: true,
        motionType: ENGINE.PhysicsMotionType.Dynamic,
        density: 0.5,
        generateCollisionEvents: false,
        gravityScale: 1
      },
      children: [ENGINE.MeshNode.create({
        name: 'BallMesh',
        geometry: new THREE.SphereGeometry(0.1, 16, 16),
        material: new THREE.MeshStandardMaterial({ color: 0xffaa00 }),
        physicsOptions: {
          enabled: true,
          contributeToParentCollider: true,
        }
      })]
    });

    world.add(ball);
    ball.setWorldPosition(spawnPos);

    // Apply upward velocity
    const physics = world.gameLoop?.physicsEngine;
    const root = ball;
    if (physics && root instanceof ENGINE.PrimitiveNode) {
      const up = new THREE.Vector3(0, 1, 0);
      const velocity = up.multiplyScalar(6); // m/s
      physics.setLinearVelocity(root, velocity);
    }

    // Brief emissive flash as feedback
    const meshMaterial = this.meshNode.material;
    if (meshMaterial instanceof THREE.MeshStandardMaterial) {
      const original = meshMaterial.emissive.clone();
      meshMaterial.emissive.setHex(0x2244ff);
      setTimeout(() => meshMaterial.emissive.copy(original), 150);
    }

    return true;
  }
}


