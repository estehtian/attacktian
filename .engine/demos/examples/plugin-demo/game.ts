import * as ENGINE from '@gnsx/genesys.js';

import { Demo } from '../../launcher/demo-metadata.js';
import { PhysicsThirdPersonGameMode } from '../../utils/shared-game-modes.js';


const defaultPluginCode = `
import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

interface DemoPluginState {
  boxTransform?: {
    position: THREE.Vector3;
    rotation: THREE.Euler;
    scale: THREE.Vector3;
  };
  elapsedTime?: number;
}

interface PluginNodeOptions extends ENGINE.SceneNodeOptions {
  elapsedTime?: number;
}

class PluginNode extends ENGINE.SceneNode {
  constructor() {
    super();
    this.isRoot = true;
  }

  private elapsedTime: number = 0;

  public override initialize(options?: PluginNodeOptions): void {
    super.initialize(options);

    if (options?.elapsedTime !== undefined) {
      this.elapsedTime = options.elapsedTime;
    }

    const mesh = ENGINE.MeshNode.create({
      geometry: new THREE.BoxGeometry(2, 2, 2),
      material: new THREE.MeshStandardMaterial({ color: 'red' }),
    });

    this.add(mesh);
  }

  public getElapsedTime(): number {
    return this.elapsedTime;
  }

  public override tickPrePhysics(deltaTime: number): void {
    super.tickPrePhysics(deltaTime);
    this.elapsedTime += deltaTime;
    
    // Rotate the mesh
    this.addWorldRotation(new THREE.Euler(0, 0.005, 0));
    
    // Change color over time using HSL
    const hue = (this.elapsedTime * 0.1) % 1; // Cycle through hues over time
    const color = new THREE.Color().setHSL(hue, 0.8, 0.5);
    
    // Change size over time using sine wave
    const sizeMultiplier = 1 + 0.5 * Math.sin(this.elapsedTime * 0.2); // Oscillate between 0.5 and 1.5
    const scale = new THREE.Vector3(sizeMultiplier, sizeMultiplier, sizeMultiplier);
    
    const meshNode = this.getNode(ENGINE.MeshNode)!;
    const material = meshNode.material as THREE.MeshStandardMaterial;
    material.color.copy(color);
    
    meshNode.setWorldScale(scale);
  }
}

export default class DemoPlugin implements ENGINE.IPlugin {
  // keep track of the nodes created by the plugin
  private pluginNodes: ENGINE.SceneNode[] = [];

  public async init(world: ENGINE.World, previousState?: DemoPluginState): Promise<boolean> {
    this.pluginNodes.push(
      new PluginNode({ 
        position: new THREE.Vector3(0, 2, -3),
        elapsedTime: previousState?.elapsedTime ?? 0
      })
    );
    if (previousState?.boxTransform) {
      this.pluginNodes[0].setWorldTransform(previousState.boxTransform);
    }
    world.add(...this.pluginNodes);
    console.log('DemoPlugin initialized');
    return true;
  }

  public async dispose(): Promise<void> {
    // destroy the nodes created by the plugin
    this.pluginNodes.forEach((node) => {
      node.destroy();
    });
    this.pluginNodes = [];
    console.log('DemoPlugin disposed');
    return Promise.resolve();
  }

  public saveState(): DemoPluginState {
    const pluginNode = this.pluginNodes[0] as PluginNode;
    return {
      boxTransform: pluginNode.getWorldTransform(),
      elapsedTime: pluginNode.getElapsedTime(),
    };
  }
}
`;

@Demo({ name: 'Plugin Demo', color: '#9C27B0' })
export class PluginDemoGame extends ENGINE.BaseGameLoop {
  private uiContainer: HTMLElement | null = null;
  constructor(container: HTMLElement) {
    super(container, {
      defaultGameModeClass: PhysicsThirdPersonGameMode,
    });
    this.setupUI();
  }

  protected override async preStart(): Promise<void> {
    ENGINE.GameBuilder.createPlayerStart(this.world, ENGINE.MathHelpers.makeVector({ up: ENGINE.CHARACTER_HEIGHT / 2 }));
    ENGINE.GameBuilder.createDefaultLighting(this.world);
    ENGINE.GameBuilder.createDefaultGround(this.world);
    ENGINE.GameBuilder.createDefaultEnvironment(this.world);
  }

  private setupUI(): void {
    this.uiContainer = document.createElement('div');
    this.uiContainer.style.position = 'absolute';
    this.uiContainer.style.top = '10px';
    this.uiContainer.style.right = '10px';
    this.uiContainer.style.zIndex = '1000';
    this.uiContainer.style.backgroundColor = 'rgba(0, 0, 0, 0.8)';
    this.uiContainer.style.padding = '10px';
    this.uiContainer.style.borderRadius = '5px';
    this.uiContainer.style.color = 'white';
    this.uiContainer.style.fontFamily = 'monospace';

    const label = document.createElement('label');
    label.textContent = 'Plugin Code:';
    label.style.display = 'block';
    label.style.marginBottom = '5px';

    const codeTextarea = document.createElement('textarea');
    codeTextarea.style.width = '20vw';
    codeTextarea.style.height = '70vh';
    codeTextarea.style.fontFamily = 'monospace';
    codeTextarea.style.fontSize = '12px';
    codeTextarea.style.boxSizing = 'border-box';
    codeTextarea.value = defaultPluginCode;

    const pluginName = 'DemoPlugin';

    const cleanLoadButton = document.createElement('button');
    cleanLoadButton.textContent = 'Clean Load';
    cleanLoadButton.style.marginTop = '10px';
    cleanLoadButton.style.padding = '5px 10px';
    cleanLoadButton.style.cursor = 'pointer';
    cleanLoadButton.style.marginRight = '10px';
    cleanLoadButton.onclick = () => this.world.pluginManager.loadPlugin(pluginName, codeTextarea.value, false);

    const reloadButton = document.createElement('button');
    reloadButton.textContent = 'Reload';
    reloadButton.style.marginTop = '10px';
    reloadButton.style.padding = '5px 10px';
    reloadButton.style.cursor = 'pointer';
    reloadButton.style.marginRight = '10px';
    reloadButton.onclick = () => this.world.pluginManager.loadPlugin(pluginName, codeTextarea.value, true);

    const closeButton = document.createElement('button');
    closeButton.textContent = 'Unload';
    closeButton.style.marginTop = '10px';
    closeButton.style.padding = '5px 10px';
    closeButton.style.cursor = 'pointer';
    closeButton.onclick = () => this.world.pluginManager.unloadPlugin(pluginName);;

    const buttonContainer = document.createElement('div');
    buttonContainer.appendChild(cleanLoadButton);
    buttonContainer.appendChild(reloadButton);
    buttonContainer.appendChild(closeButton);

    this.uiContainer.appendChild(label);
    this.uiContainer.appendChild(codeTextarea);
    this.uiContainer.appendChild(buttonContainer);

    this.container.appendChild(this.uiContainer);
  }

  public override destroy(): void {
    if (this.uiContainer) {
      this.container.removeChild(this.uiContainer);
    }
    super.destroy();
  }
}
