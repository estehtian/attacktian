import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

interface ColorChangingLightOptions extends ENGINE.SceneNodeOptions {
  lightColor?: THREE.Color;
  intensity?: number;
}

class ColorChangingLight extends ENGINE.SceneNode {
  constructor() {
    super();
    this.isRoot = true;
  }

  private elapsedTime: number = 0;
  private lightNode!: ENGINE.PointLightNode;
  public lightColor?: THREE.Color;
  public intensity?: number;

  public override initialize(options?: ColorChangingLightOptions): void {
    super.initialize(options);

    this.lightColor = options?.lightColor;
    this.intensity = options?.intensity;

    const lightNode = ENGINE.PointLightNode.create({
      name: 'PointLight',
      color: this.lightColor ?? new THREE.Color(1, 1, 1),
      intensity: this.intensity ?? 5,
      distance: 10,
      decay: 1,
    });
    this.add(lightNode);
    this.lightNode = lightNode;

    // Add a small glowing sphere to visualize the light
    const glowSphere = ENGINE.MeshNode.create({
      name: 'GlowSphere',
      geometry: new THREE.SphereGeometry(0.2, 16, 16),
      material: new THREE.MeshBasicMaterial({
        color: this.lightColor ?? new THREE.Color(1, 1, 1),
        transparent: true,
        opacity: 0.8
      }),
    });
    this.add(glowSphere);
  }

  public override tickPrePhysics(deltaTime: number): void {
    super.tickPrePhysics(deltaTime);
    this.elapsedTime += deltaTime;

    // Change color over time using HSL
    const hue = (this.elapsedTime * 0.2) % 1;
    const color = new THREE.Color().setHSL(hue, 0.8, 0.6);

    // Pulse intensity
    const intensity = 3 + Math.sin(this.elapsedTime * 2) * 2;

    this.lightNode.color = color;
    this.lightNode.intensity = intensity;

    // Update the glow sphere color
    const glowSphere = this.getNode(ENGINE.MeshNode);
    if (glowSphere) {
      const material = glowSphere.material as THREE.MeshBasicMaterial;
      material.color.copy(color);
    }
  }
}

class OrbitingLights extends ENGINE.SceneNode {
  private elapsedTime: number = 0;
  public lights: ColorChangingLight[] = [];
  private orbitRadius: number = 3;

  constructor() {
    super();
    this.isRoot = true;
    // Lights will be created in beginPlay when we have access to world
  }

  public override beginPlay(): boolean {
    if (!super.beginPlay()) {
      return false;
    }
    const world = this.getWorld();
    if (!world) return true;

    // Create 3 orbiting lights
    const numLights = 3;
    for (let i = 0; i < numLights; i++) {
      const angle = (i / numLights) * Math.PI * 2;
      const lightPos = new THREE.Vector3(
        Math.cos(angle) * this.orbitRadius,
        1,
        Math.sin(angle) * this.orbitRadius
      );

      const light = ColorChangingLight.create({
        position: lightPos,
        lightColor: new THREE.Color().setHSL(i / numLights, 1, 0.5),
        intensity: 4,
      });

      this.lights.push(light);
      world.add(light);
    }

    return true;
  }

  public override tickPrePhysics(deltaTime: number): void {
    super.tickPrePhysics(deltaTime);
    this.elapsedTime += deltaTime;

    // Orbit the lights around the center
    this.lights.forEach((light, index) => {
      const angle = (this.elapsedTime * 0.5) + (index / this.lights.length) * Math.PI * 2;
      const x = Math.cos(angle) * this.orbitRadius;
      const z = Math.sin(angle) * this.orbitRadius;
      const y = 1 + Math.sin(this.elapsedTime + index) * 0.5;

      light.setWorldPosition(new THREE.Vector3(x, y, z));
    });
  }

  public override endPlay(): boolean {
    if (!super.endPlay()) {
      return false;
    }
    // Clean up all individual light nodes when the orbiting lights node is destroyed
    this.lights.forEach((light) => {
      if (light.getPlayState() !== ENGINE.PlayState.Ended) {
        light.destroy();
      }
    });
    this.lights = [];
    return true;
  }
}

export default class DynamicLightingPlugin implements ENGINE.IPlugin {
  private pluginNodes: ENGINE.SceneNode[] = [];
  private orbitingLights: OrbitingLights | null = null;

  public async init(world: ENGINE.World, previousState?: any): Promise<boolean> {
    this.orbitingLights = OrbitingLights.create({
      position: new THREE.Vector3(0, 2, 0),
    });
    this.pluginNodes.push(this.orbitingLights);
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
