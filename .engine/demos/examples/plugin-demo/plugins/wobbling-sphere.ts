import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

class WobblingSphere extends ENGINE.SceneNode {
  constructor() {
    super();
    this.isRoot = true;
  }

  private elapsedTime: number = 0;

  public override initialize(options?: ENGINE.SceneNodeOptions): void {
    super.initialize(options);

    const mesh = ENGINE.MeshNode.create({
      name: 'SphereMesh',
      geometry: new THREE.SphereGeometry(1, 32, 32),
      material: new THREE.MeshStandardMaterial({ color: 'cyan' }),
    });
    mesh.castShadow = true;

    this.add(mesh);
  }

  public override tickPrePhysics(deltaTime: number): void {
    super.tickPrePhysics(deltaTime);
    this.elapsedTime += deltaTime;

    // Create wobbling effect using sine waves
    const wobbleX = Math.sin(this.elapsedTime * 2) * 0.5;
    const wobbleY = Math.cos(this.elapsedTime * 3) * 0.3;
    const wobbleZ = Math.sin(this.elapsedTime * 1.5) * 0.4;

    // Apply wobble to position
    const basePosition = new THREE.Vector3(2, 2, -3);
    const wobblingPosition = basePosition.clone().add(new THREE.Vector3(wobbleX, wobbleY, wobbleZ));
    this.setWorldPosition(wobblingPosition);

    // Add rotation wobble
    const rotationWobble = new THREE.Euler(
      Math.sin(this.elapsedTime * 1.2) * 0.2,
      this.elapsedTime * 0.5,
      Math.cos(this.elapsedTime * 1.8) * 0.3
    );
    this.setWorldRotation(rotationWobble);
  }
}

export default class WobblingSpherePlugin implements ENGINE.IPlugin {
  private pluginNodes: ENGINE.SceneNode[] = [];

  public async init(world: ENGINE.World, previousState?: any): Promise<boolean> {
    this.pluginNodes.push(
      WobblingSphere.create({
        position: new THREE.Vector3(2, 2, -3),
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
