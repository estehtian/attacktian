import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

interface VRProjectileNodeOptions extends ENGINE.SceneNodeOptions {
  startPosition?: THREE.Vector3;
  direction?: THREE.Vector3;
  speed?: number;
  lifetime?: number;
}

/**
 * Simple projectile node for rifle shots
 */
export class VRProjectileNode extends ENGINE.SceneNode {
  constructor() {
    super();
    this.isRoot = true;
  }

  private direction: THREE.Vector3 = new THREE.Vector3(0, 0, -1);
  private speed: number = 10;
  private lifetime: number = 2000;
  private startTime: number = 0;

  public override initialize(options?: VRProjectileNodeOptions): void {
    super.initialize(options);

    const meshNode = ENGINE.MeshNode.create({
      name: 'ProjectileMesh',
      geometry: new THREE.SphereGeometry(0.02, 8, 8),
      material: new THREE.MeshBasicMaterial({
        color: 0xffff00,
        transparent: true,
        opacity: 0.8
      })
    });
    this.add(meshNode);

    if (options?.direction) {
      this.direction = options.direction.clone().normalize();
    }
    if (options?.speed !== undefined) {
      this.speed = options.speed;
    }
    if (options?.lifetime !== undefined) {
      this.lifetime = options.lifetime;
    }
    this.startTime = Date.now();
  }

  public override beginPlay(): boolean {
    if (!super.beginPlay()) {
      return false;
    }
    // Set up tick to move projectile
    this.onTickPrePhysics.add((node, deltaTimeMS) => {
      this.updateProjectile(deltaTimeMS);
    });

    return true;
  }

  private updateProjectile(deltaTimeMS: number): void {
    const currentTime = Date.now();

    // Check lifetime
    if (currentTime - this.startTime > this.lifetime) {
      this.destroy();
      return;
    }

    // Move projectile
    const deltaSeconds = deltaTimeMS / 1000;
    const movement = this.direction.clone().multiplyScalar(this.speed * deltaSeconds);
    this.position.add(movement);

    // Simple collision check with world bounds
    const pos = this.position;
    if (pos.y < -5 || Math.abs(pos.x) > 50 || Math.abs(pos.z) > 50) {
      console.log('[VRProjectile] Hit boundary, destroying');
      this.destroy();
    }
  }
}
