import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

class InstancedForest extends ENGINE.SceneNode {
  constructor() {
    super();
    this.isRoot = true;
  }

  private elapsedTime: number = 0;
  private instancedMesh!: ENGINE.InstancedMeshNode;
  private treeCount: number = 100;
  private windStrength: number = 0.5;

  public override initialize(options?: ENGINE.SceneNodeOptions): void {
    super.initialize(options);

    const instancedMesh = ENGINE.InstancedMeshNode.create({
      name: 'InstancedTrees',
      geometry: new THREE.ConeGeometry(0.3, 2, 8),
      material: new THREE.MeshStandardMaterial({
        color: new THREE.Color(0.2, 0.6, 0.2),
        roughness: 0.8,
      }),
      maxInstances: 100,
    });
    this.add(instancedMesh);
    this.instancedMesh = instancedMesh;

    this.setupTrees();
  }

  private setupTrees(): void {
    const transforms: ENGINE.InstanceTransform[] = [];
    const colors: THREE.Color[] = [];

    for (let i = 0; i < this.treeCount; i++) {
      // Random position in a circle
      const angle = Math.random() * Math.PI * 2;
      const radius = 3 + Math.random() * 8;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const y = 0;

      // Random scale and rotation
      const scale = 0.8 + Math.random() * 0.6;
      const rotY = Math.random() * Math.PI * 2;

      // Create transform
      transforms.push({
        position: new THREE.Vector3(x, y, z),
        rotation: new THREE.Euler(0, rotY, 0),
        scale: new THREE.Vector3(scale, scale, scale)
      });

      // Random green color variation
      const color = new THREE.Color().setHSL(0.3 + Math.random() * 0.1, 0.6 + Math.random() * 0.2, 0.3 + Math.random() * 0.2);
      colors.push(color);
    }

    // Set all transforms at once - this properly sets the instance count
    this.instancedMesh.setInstanceTransforms(transforms);

    this.instancedMesh.setInstanceColors(colors);

    this.instancedMesh.updateInstanceMatrix();
  }

  public override tickPrePhysics(deltaTime: number): void {
    super.tickPrePhysics(deltaTime);
    this.elapsedTime += deltaTime;

    // Animate trees swaying in the wind
    for (let i = 0; i < this.treeCount; i++) {
      // Get current transform
      const transform = this.instancedMesh.getInstanceTransform(i);
      if (!transform || !transform.rotation) continue;

      // Wind effect - create gentle swaying motion
      const windX = Math.sin(this.elapsedTime * 1.2 + i * 0.1) * this.windStrength * 0.05;
      const windZ = Math.cos(this.elapsedTime * 1.8 + i * 0.2) * this.windStrength * 0.03;

      // Apply wind to the original rotation (preserve the original Y rotation)
      const originalY = transform.rotation.y;
      transform.rotation.set(windX, originalY, windZ);

      this.instancedMesh.setInstanceTransform(i, transform);
    }

    this.instancedMesh.updateInstanceMatrix();
  }
}

class ForestGround extends ENGINE.SceneNode {
  constructor() {
    super();
    this.isRoot = true;
  }

  public override initialize(options?: ENGINE.SceneNodeOptions): void {
    super.initialize(options);

    const mesh = ENGINE.MeshNode.create({
      name: 'GroundMesh',
      geometry: new THREE.CircleGeometry(12, 32),
      material: new THREE.MeshStandardMaterial({
        color: new THREE.Color(0.3, 0.4, 0.2),
        roughness: 0.9,
      }),
    });
    mesh.receiveShadow = true;

    this.add(mesh);
  }
}

class ForestAmbience extends ENGINE.SceneNode {
  constructor() {
    super();
    this.isRoot = true;
  }

  private elapsedTime: number = 0;
  private ambientLight!: ENGINE.AmbientLightNode;
  private fog!: ENGINE.FogNode;

  public override initialize(options?: ENGINE.SceneNodeOptions): void {
    super.initialize(options);

    const ambientLight = ENGINE.AmbientLightNode.create({
      name: 'AmbientLight',
      color: new THREE.Color(0.4, 0.6, 0.8),
      intensity: 0.3,
    });
    this.add(ambientLight);
    this.ambientLight = ambientLight;

    const fog = ENGINE.FogNode.create({
      name: 'Fog',
      fogMode: ENGINE.FogMode.Linear,
      fogColor: new THREE.Color(0.7, 0.8, 0.9),
      fogNear: 5,
      fogFar: 20,
    });
    this.add(fog);
    this.fog = fog;
  }

  public override tickPrePhysics(deltaTime: number): void {
    super.tickPrePhysics(deltaTime);
    this.elapsedTime += deltaTime;

    // Subtle lighting changes to simulate time of day
    const timeOfDay = (Math.sin(this.elapsedTime * 0.1) + 1) * 0.5;
    const intensity = 0.2 + timeOfDay * 0.3;

    this.ambientLight.intensity = intensity;

    // Subtle fog color changes
    const fogColor = new THREE.Color().setHSL(0.6, 0.3, 0.7 + timeOfDay * 0.2);
    this.fog.fogColor = fogColor;
  }
}

export default class InstancedForestPlugin implements ENGINE.IPlugin {
  private pluginNodes: ENGINE.SceneNode[] = [];

  public async init(world: ENGINE.World, previousState?: any): Promise<boolean> {
    this.pluginNodes.push(
      ForestGround.create({
        position: new THREE.Vector3(8, -0.5, 8),
      }),
      InstancedForest.create({
        position: new THREE.Vector3(8, 0, 8),
      }),
      ForestAmbience.create({
        position: new THREE.Vector3(8, 5, 8),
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
