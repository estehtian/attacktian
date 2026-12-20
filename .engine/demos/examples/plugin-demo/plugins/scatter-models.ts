import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

const GLTF_MODELS = [
  '@engine/assets/models/SM_ChamferCube.glb',
  '@engine/assets/models/SM_Cylinder.glb',
  '@engine/assets/models/SM_Sphere.glb',
  '@engine/assets/models/SM_Torus.glb',
  '@engine/assets/models/SM_Pyramid.glb',
];

interface ScatteredModelOptions extends ENGINE.SceneNodeOptions {
  modelPath?: string;
}

class ScatteredModel extends ENGINE.SceneNode {
  constructor() {
    super();
    this.isRoot = true;
  }

  public modelPath?: string;

  public override initialize(options?: ScatteredModelOptions): void {
    super.initialize(options);

    this.modelPath = options?.modelPath;

    const mesh = ENGINE.ModelMeshNode.create({ name: 'ScatteredGLTFMesh' });
    if (this.modelPath && this.modelPath.length > 0) {
      mesh.modelUrl = this.modelPath;
    }

    mesh.castShadow = true;
    mesh.receiveShadow = true;

    this.add(mesh);
  }
}

export default class ScatterModelsPlugin implements ENGINE.IPlugin {
  private pluginNodes: ENGINE.SceneNode[] = [];

  public async init(world: ENGINE.World, previousState?: any): Promise<boolean> {
    // Get player position - look for Pawn first, then fallback to origin
    const pawn = world.getNode(ENGINE.Pawn);
    const playerPosition = pawn ? pawn.getWorldPosition() : new THREE.Vector3(0, 0, 0);

    // Scatter 15 random models around the player
    const scatterRadius = 10;
    const numModels = 15;

    for (let i = 0; i < numModels; i++) {
      // Random position in a circle around player
      const angle = (Math.PI * 2 * i) / numModels + (Math.random() - 0.5) * 0.5;
      const distance = 3 + Math.random() * scatterRadius;
      const x = playerPosition.x + Math.cos(angle) * distance;
      const z = playerPosition.z + Math.sin(angle) * distance;
      const y = playerPosition.y + Math.random() * 2;

      // Random model and scale
      const modelPath = GLTF_MODELS[Math.floor(Math.random() * GLTF_MODELS.length)];
      const scale = 0.5 + Math.random() * 1.5;

      const scatteredModel = ScatteredModel.create({
        position: new THREE.Vector3(x, y, z),
        rotation: new THREE.Euler(0, Math.random() * Math.PI * 2, 0),
        scale: new THREE.Vector3(scale, scale, scale),
        modelPath,
      });

      this.pluginNodes.push(scatteredModel);
    }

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
