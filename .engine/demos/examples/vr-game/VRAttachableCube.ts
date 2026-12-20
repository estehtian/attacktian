import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

interface VRAttachableCubeOptions extends ENGINE.PrimitiveNodeOptions {
  color?: number;
}

/**
 * Simple VR Attachable Cube - demonstrates minimal implementation with physics
 */
export class VRAttachableCube extends ENGINE.PrimitiveNode {
  constructor() {
    super();
    this.isRoot = true;
  }

  @ENGINE.property()
  private meshNode!: ENGINE.MeshNode;
  public color: number = 0xff0000;

  public override initialize(options?: VRAttachableCubeOptions): void {
    super.initialize({
      ...options,
      physicsOptions: {
        enabled: true,
        motionType: ENGINE.PhysicsMotionType.Dynamic,
        density: 1.0,
        generateCollisionEvents: false,
        ...options?.physicsOptions,
      },
      children: [ENGINE.MeshNode.create({
        name: 'CubeMesh',
        geometry: new THREE.BoxGeometry(0.5, 0.5, 0.5),
        material: new THREE.MeshStandardMaterial({
          color: this.color,
          roughness: 0.4,
          metalness: 0.6
        }),
        physicsOptions: {
          enabled: true,
          contributeToParentCollider: true,
        }
      })]
    });

    this.meshNode = this.getNode(ENGINE.MeshNode)!;

    const grabbable = ENGINE.VRGrabbableNode.create({
      name: 'Grabbable',
      vrAttachmentInputType: 'select',
      attachmentMode: 'beam',
      useBeamPickupDistance: true,
      beamPickupDistance: 2,
      hideController: false
    });

    this.meshNode.add(grabbable);

    if (options?.color !== undefined) {
      this.color = options.color;
      const material = this.meshNode.material as THREE.MeshStandardMaterial;
      material.color.setHex(options.color);
    }
  }
}
