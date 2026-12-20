import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';


class SimpleCube extends ENGINE.SceneNode {
  constructor() {
    super();
    this.isRoot = true;
  }

  public override initialize(options?: ENGINE.SceneNodeOptions): void {
    super.initialize(options);

    const mesh = ENGINE.MeshNode.create({
      name: 'CubeMesh',
      geometry: new THREE.BoxGeometry(1, 1, 1),
      material: new THREE.MeshStandardMaterial({ color: 'yellow' }),
    });
    mesh.castShadow = true;

    this.add(mesh);
  }
}

export default class SimpleCubePlugin implements ENGINE.IPlugin {
  // keep track of the nodes created by the plugin
  private pluginNodes: ENGINE.SceneNode[] = [];

  public async init(world: ENGINE.World, previousState?: any): Promise<boolean> {
    this.pluginNodes.push(
      SimpleCube.create({
        position: new THREE.Vector3(0, 2, -3),
      })
    );
    world.add(...this.pluginNodes);
    return true;
  }

  public async dispose(): Promise<void> {
    // destroy the nodes created by the plugin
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
