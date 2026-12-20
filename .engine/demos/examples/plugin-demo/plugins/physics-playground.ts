import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

interface PhysicsBoxOptions extends ENGINE.SceneNodeOptions {
  color?: THREE.Color;
}

class PhysicsBox extends ENGINE.SceneNode {
  constructor() {
    super();
    this.isRoot = true;
  }

  public color?: THREE.Color;

  public override initialize(options?: PhysicsBoxOptions): void {
    super.initialize(options);
    this.color = options?.color;

    const mesh = ENGINE.MeshNode.create({
      name: 'BoxMesh',
      geometry: new THREE.BoxGeometry(0.5, 0.5, 0.5),
      material: new THREE.MeshStandardMaterial(),
      physicsOptions: {
        motionType: ENGINE.PhysicsMotionType.Dynamic,
        density: 1,
        generateCollisionEvents: true,
      }
    });

    const material = mesh.material as THREE.MeshStandardMaterial;
    material.color = this.color ?? new THREE.Color(Math.random(), Math.random(), Math.random());

    mesh.castShadow = true;
    mesh.receiveShadow = true;

    this.add(mesh);
  }
}

interface PhysicsSphereOptions extends ENGINE.SceneNodeOptions {
  color?: THREE.Color;
}

class PhysicsSphere extends ENGINE.SceneNode {
  constructor() {
    super();
    this.isRoot = true;
  }

  public color?: THREE.Color;

  public override initialize(options?: PhysicsSphereOptions): void {
    super.initialize(options);
    this.color = options?.color;

    const mesh = ENGINE.MeshNode.create({
      name: 'SphereMesh',
      geometry: new THREE.SphereGeometry(0.3, 16, 16),
      material: new THREE.MeshStandardMaterial(),
      physicsOptions: {
        motionType: ENGINE.PhysicsMotionType.Dynamic,
        density: 0.8,
        generateCollisionEvents: true,
      }
    });

    const material = mesh.material as THREE.MeshStandardMaterial;
    material.color = this.color ?? new THREE.Color(Math.random(), Math.random(), Math.random());

    mesh.castShadow = true;
    mesh.receiveShadow = true;

    this.add(mesh);
  }
}

class ObjectSpawner extends ENGINE.SceneNode {
  constructor() {
    super();
    this.isRoot = true;
  }

  private spawnTimer: number = 0;
  private spawnInterval: number = 2; // seconds
  private maxObjects: number = 15;
  private spawnedObjects: ENGINE.SceneNode[] = [];

  public override initialize(options?: ENGINE.SceneNodeOptions): void {
    super.initialize(options);

    const mesh = ENGINE.MeshNode.create({
      name: 'SpawnerMesh',
      geometry: new THREE.ConeGeometry(0.5, 1, 8),
      material: new THREE.MeshStandardMaterial({
        color: 'orange',
        emissive: new THREE.Color(0.2, 0.1, 0)
      }),
    });
    mesh.castShadow = true;

    this.add(mesh);
  }

  public override tickPrePhysics(deltaTime: number): void {
    super.tickPrePhysics(deltaTime);

    this.spawnTimer += deltaTime;

    // Clean up destroyed objects
    this.spawnedObjects = this.spawnedObjects.filter(obj => obj.getPlayState() !== ENGINE.PlayState.Ended);

    // Remove objects that are too far away or too old
    this.spawnedObjects.forEach((obj, index) => {
      const pos = obj.getWorldPosition();
      if (pos.y < -20 || pos.length() > 50) {
        obj.destroy();
        this.spawnedObjects.splice(index, 1);
      }
    });

    // Spawn new object if needed
    if (this.spawnTimer >= this.spawnInterval && this.spawnedObjects.length < this.maxObjects) {
      this.spawnObject();
      this.spawnTimer = 0;
    }

    // Rotate the spawner
    this.addWorldRotation(new THREE.Euler(0, deltaTime * 2, 0));
  }

  private spawnObject(): void {
    const world = this.getWorld();
    if (!world) return;

    const spawnerPos = this.getWorldPosition();
    const spawnPos = new THREE.Vector3(
      spawnerPos.x + (Math.random() - 0.5) * 2,
      spawnerPos.y + 3,
      spawnerPos.z + (Math.random() - 0.5) * 2
    );

    // Randomly spawn boxes or spheres
    const spawnBox = Math.random() > 0.5;
    const obj = spawnBox ?
      PhysicsBox.create({ position: spawnPos }) :
      PhysicsSphere.create({ position: spawnPos });

    // Add some initial velocity
    const velocity = new THREE.Vector3(
      (Math.random() - 0.5) * 5,
      Math.random() * 3,
      (Math.random() - 0.5) * 5
    );

    // Apply impulse after a frame to ensure physics is initialized
    setTimeout(() => {
      const physicsEngine = world.gameLoop?.physicsEngine;
      const mesh = obj.getNode(ENGINE.MeshNode);
      if (physicsEngine && mesh) {
        physicsEngine.setLinearVelocity(mesh, velocity);
      }
    }, 16);

    this.spawnedObjects.push(obj);
    world.add(obj);
  }

  public override endPlay(): boolean {
    if (!super.endPlay()) {
      return false;
    }
    // Clean up all spawned objects when the spawner is destroyed
    this.spawnedObjects.forEach((obj) => {
      if (obj.getPlayState() !== ENGINE.PlayState.Ended) {
        obj.destroy();
      }
    });
    this.spawnedObjects = [];
    return true;
  }
}

class PhysicsGround extends ENGINE.SceneNode {
  constructor() {
    super();
    this.isRoot = true;
  }

  public override initialize(options?: ENGINE.SceneNodeOptions): void {
    super.initialize(options);

    const mesh = ENGINE.MeshNode.create({
      name: 'GroundMesh',
      geometry: new THREE.PlaneGeometry(20, 20),
      material: new THREE.MeshStandardMaterial({
        color: 'gray',
        roughness: 0.8,
      }),
      physicsOptions: {
        motionType: ENGINE.PhysicsMotionType.Static,
      }
    });
    mesh.receiveShadow = true;

    this.add(mesh);
  }
}

export default class PhysicsPlaygroundPlugin implements ENGINE.IPlugin {
  private pluginNodes: ENGINE.SceneNode[] = [];

  public async init(world: ENGINE.World, previousState?: any): Promise<boolean> {
    this.pluginNodes.push(
      PhysicsGround.create({
        position: new THREE.Vector3(0, -2, 0),
      }),
      ObjectSpawner.create({
        position: new THREE.Vector3(-2, 2, 2),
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
