import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';


//=================================================================================================
// TIER 3: Moving Cube - Dynamic spawned object with continuous replication
//=================================================================================================

interface MovingCubeNodeOptions extends ENGINE.SceneNodeOptions {
  pathOffset?: number;
}

@ENGINE.GameClass()
export class MovingCubeNode extends ENGINE.SceneNode {
  constructor() {
    super();
    this.isRoot = true;
  }

  private time: number = 0;
  private pathRadius: number = 5;
  private speed: number = 1;
  private height: number = 2;
  private pathOffset: number = 0;
  private lifeTime: number = 0;
  private maxLifeTime: number = 60; // 60 seconds
  private material!: THREE.MeshStandardMaterial;

  /**
   * Server-written transform. A node's own transform is not replicated, so clients snap to this.
   * The `net` block is written by hand: the property metadata generator does not scan demos.
   */
  @ENGINE.property({
    replicate: true,
    hidden: true,
    transient: true,
    net: { netType: 'struct', structClass: ENGINE.NetTransform },
  })
  private netTransform: ENGINE.NetTransform = new ENGINE.NetTransform();

  public override initialize(options?: MovingCubeNodeOptions): void {
    this.material = new THREE.MeshStandardMaterial({
      color: 0xff6600,
      emissive: 0xff3300,
      emissiveIntensity: 0.3
    });

    super.initialize({
      ...options,
      children: [ENGINE.MeshNode.create({
        name: 'CubeMesh',
        geometry: new THREE.BoxGeometry(1, 1, 1),
        material: this.material,
        castShadow: true,
        receiveShadow: true,
      })]
    });

    // Set path offset for staggered movement
    this.pathOffset = options?.pathOffset ?? 0;

    // Set initial position based on path offset
    // This ensures the node spawns at the correct position on both server and client
    const x = Math.cos(this.time + this.pathOffset) * this.pathRadius;
    const z = Math.sin(this.time + this.pathOffset) * this.pathRadius;
    const y = this.height + Math.sin(this.time * 2) * 0.5;
    this.setWorldPosition(new THREE.Vector3(x, y, z));

    this.replicated = true;
  }

  public override beginPlay(): boolean {
    if (!super.beginPlay()) {
      return false;
    }
    if (this.isSimulatedProxy()) {
      this.material.color.setHex(0x00ff00);
    }

    return true;
  }

  public override tickPrePhysics(deltaTime: number): void {
    super.tickPrePhysics(deltaTime);

    // Only move on server - clients apply the replicated netTransform in onRepNetTransform
    if (this.hasAuthority()) {
      this.time += deltaTime * this.speed;
      this.lifeTime += deltaTime;

      // Destroy after max lifetime
      if (this.lifeTime >= this.maxLifeTime) {
        console.log(`[MovingCubeNode] Destroying cube after ${this.maxLifeTime}s`);
        this.destroy();
        return;
      }

      // Move in a circular path with offset
      const x = Math.cos(this.time + this.pathOffset) * this.pathRadius;
      const z = Math.sin(this.time + this.pathOffset) * this.pathRadius;
      const y = this.height + Math.sin(this.time * 2) * 0.5; // Oscillate vertically

      this.setWorldPosition(new THREE.Vector3(x, y, z));

      // Add some rotation for visual interest
      this.setWorldRotation(new THREE.Euler(
        this.time * 0.5,
        this.time,
        this.time * 0.3
      ));

      this.netTransform.position.copy(this.getWorldPosition());
      this.netTransform.rotation.copy(this.getWorldRotation());
      this.netTransform.scale.copy(this.getWorldScale());
    }
  }

  /** Client: snap to the transform the server last sent. */
  public onRepNetTransform(): void {
    if (this.hasAuthority()) {
      return;
    }
    this.setWorldPosition(this.netTransform.position);
    this.setWorldRotation(this.netTransform.rotation);
    this.setWorldScale(this.netTransform.scale);
  }
}
