/**
 * VehicleGame - walk up to a car and drive it (E to get in), on a test track: ramps of 10° and 20°, rolling bumps, speed
 * bumps and a trigger gate the wheels must drive through. URL: `?demo=vehicle`; `gui=0` hides the panel.
 */
import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { Demo } from '../../launcher/demo-metadata.js';
import { DemoPane } from '../../utils/demo-pane.js';
import { demoParams } from '../../utils/demo-params.js';

import { BaseVehicle } from './base-vehicle.js';
import { MeshVehicle } from './mesh-vehicle.js';
import { VehicleGamePlayer } from './player.js';
import { PrimitiveVehicle } from './primitive-vehicle.js';
import { VehicleGamePlayerController } from './VehicleGamePlayerController.js';

/** Height of the default ground's top face. */
const GROUND_TOP = -ENGINE.CHARACTER_HEIGHT / 2 + 0.05;

const STATIC_PHYSICS: ENGINE.NodePhysicsOptions = {
  enabled: true,
  motionType: ENGINE.PhysicsMotionType.Static,
  collisionProfile: ENGINE.DefaultCollisionProfile.BlockAll,
};

@Demo({ name: 'Vehicle', color: '#4CAF50' })
export class VehicleGame extends ENGINE.BaseGameLoop {
  private controlsUI: HTMLElement | null = null;
  private readonly panel: DemoPane;
  /** Where each car started, for the panel's reset. */
  private readonly starts = new Map<BaseVehicle, THREE.Vector3>();

  constructor(container: HTMLElement) {
    super(container);
    const settings = { resetCars: (): void => this.resetCars() };
    this.panel = new DemoPane(container, { title: 'Vehicle', hidden: demoParams.guiHidden });
    this.panel.main.add(settings, 'resetCars').name('Reset cars');

    const physicsVehicle = (): ENGINE.IPhysicsVehicle | null =>
      this.drivenCar()?.getVehicleMovement()?.getPhysicsVehicle() ?? null;
    const readout = {
      get speed(): string {
        const speed = physicsVehicle()?.getState()?.speed;
        return speed === undefined ? '-' : `${(speed * 3.6).toFixed(1)} km/h`;
      },
      get wheels(): string {
        const state = physicsVehicle()?.getState();
        return state ? `${state.wheelsOnGround} / ${state.totalWheels} on the ground` : '-';
      },
    };
    const folder = this.panel.main.addFolder('Driven car');
    folder.add(readout, 'speed').name('Speed').disable();
    folder.add(readout, 'wheels').name('Wheels').disable();
    this.panel.startLiveRefresh();
  }

  protected override async preStart(): Promise<void> {
    // Setup lighting
    ENGINE.GameBuilder.createDefaultLighting(this.world, false);
    ENGINE.GameBuilder.createDefaultEnvironment(this.world);

    // Create ground
    ENGINE.GameBuilder.createDefaultGround(this.world);

    // Create vehicle
    this.createVehicle();
    this.createTestTrack();

    // Show controls UI
    this.showControlsUI();
  }

  private createVehicle(): void {
    const primitiveVehicle = PrimitiveVehicle.create({
      position: new THREE.Vector3(0, 0, -5),
    });

    const meshVehicle = MeshVehicle.create({
      position: new THREE.Vector3(5, 0, -5),
    });

    const player = VehicleGamePlayer.create({
      position: new THREE.Vector3(0, 2, 0),
    });

    const controller = VehicleGamePlayerController.create();
    controller.possess(player);

    this.world!.add(controller, player, primitiveVehicle, meshVehicle);
    this.starts.set(primitiveVehicle, primitiveVehicle.position.clone());
    this.starts.set(meshVehicle, meshVehicle.position.clone());
  }

  /** Ramps, rolling bumps, speed bumps and a trigger gate ahead of the cars. */
  private createTestTrack(): void {
    const nodes: ENGINE.SceneNode[] = [
      this.ramp(10, ENGINE.MathHelpers.makeVector({ forward: 25 }), ENGINE.Color.CYAN),
      this.ramp(20, ENGINE.MathHelpers.makeVector({ forward: 25, right: 25 }), ENGINE.Color.ORANGE),
      this.rollingBumps(ENGINE.MathHelpers.makeVector({ forward: 70 })),
      // A trigger the wheel rays must not take for ground.
      ENGINE.MeshNode.create({
        position: ENGINE.MathHelpers.makeVector({ forward: 25, right: -25, up: GROUND_TOP + 2 }),
        geometry: new THREE.BoxGeometry(8, 4, 1),
        material: new THREE.MeshStandardMaterial({ color: ENGINE.Color.GREEN, transparent: true, opacity: 0.35 }),
        physicsOptions: {
          enabled: true,
          motionType: ENGINE.PhysicsMotionType.Static,
          collisionProfile: ENGINE.DefaultCollisionProfile.OverlapAll,
        },
      }),
    ];
    // Speed bumps, 15 cm high, in a row past the gate.
    for (let i = 0; i < 6; i++) {
      nodes.push(ENGINE.MeshNode.create({
        position: ENGINE.MathHelpers.makeVector({ forward: 40 + i * 6, right: -25, up: GROUND_TOP + 0.075 }),
        geometry: new THREE.BoxGeometry(8, 0.15, 0.6),
        material: new THREE.MeshStandardMaterial({ color: ENGINE.Color.YELLOW }),
        physicsOptions: STATIC_PHYSICS,
      }));
    }
    this.world!.add(...nodes);
  }

  /** A static ramp 8 m wide and 16 m long rising forward at `degrees`, its low edge at `lowEdge` on the ground. */
  private ramp(degrees: number, lowEdge: THREE.Vector3, color: THREE.ColorRepresentation): ENGINE.MeshNode {
    const angle = THREE.MathUtils.degToRad(degrees);
    const length = 16;
    const thickness = 0.5;
    const position = new THREE.Vector3(lowEdge.x, GROUND_TOP, lowEdge.z)
      .add(new THREE.Vector3(0, Math.sin(angle), -Math.cos(angle)).multiplyScalar(length / 2))
      .add(new THREE.Vector3(0, -Math.cos(angle), -Math.sin(angle)).multiplyScalar(thickness / 2));
    return ENGINE.MeshNode.create({
      position,
      rotation: new THREE.Euler(angle, 0, 0),
      geometry: new THREE.BoxGeometry(8, thickness, length),
      material: new THREE.MeshStandardMaterial({ color }),
      physicsOptions: STATIC_PHYSICS,
    });
  }

  /** A 30 × 40 m patch of rolling bumps up to 35 cm high (a triangle mesh), flat at its edges. */
  private rollingBumps(centre: THREE.Vector3): ENGINE.MeshNode {
    const width = 30;
    const length = 40;
    const geometry = new THREE.PlaneGeometry(width, length, 60, 80);
    geometry.rotateX(-Math.PI / 2);
    const positions = geometry.getAttribute('position');
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i);
      const z = positions.getZ(i);
      const edgeFade = Math.sin(Math.PI * (x / width + 0.5)) * Math.sin(Math.PI * (z / length + 0.5));
      positions.setY(i, 0.35 * edgeFade * (0.5 + 0.5 * Math.sin(x * 0.8) * Math.cos(z * 0.6)));
    }
    geometry.computeVertexNormals();
    return ENGINE.MeshNode.create({
      position: new THREE.Vector3(centre.x, GROUND_TOP + 0.01, centre.z),
      geometry,
      material: new THREE.MeshStandardMaterial({ color: ENGINE.Color.BROWN }),
      physicsOptions: { ...STATIC_PHYSICS, collisionMeshType: ENGINE.CollisionMeshType.Trimesh },
    });
  }

  /** The car a player drives, or else the first car. */
  private drivenCar(): BaseVehicle | null {
    const cars = this.getWorld()?.getNodes(BaseVehicle) ?? [];
    return cars.find(car => car.getController()) ?? cars[0] ?? null;
  }

  /** Puts every car back where it started, facing forward and standing still. */
  private resetCars(): void {
    for (const [car, start] of this.starts) {
      car.teleport({ position: start, rotation: new THREE.Euler() });
    }
  }

  private showControlsUI(): void {
    // Create the controls overlay
    this.controlsUI = document.createElement('div');
    this.controlsUI.style.cssText = `
      position: absolute;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      background: rgba(0, 0, 0, 0.9);
      color: white;
      padding: 30px;
      border-radius: 15px;
      font-family: Arial, sans-serif;
      font-size: 16px;
      max-width: 500px;
      z-index: 1000;
      box-shadow: 0 4px 20px rgba(0, 0, 0, 0.5);
      border: 2px solid #00ff88;
    `;

    this.controlsUI.innerHTML = `
      <h2 style="color: #00ff88; margin-top: 0; text-align: center;">Vehicle Demo Controls</h2>
      
      <div style="margin: 20px 0;">
        <h3 style="color: #ffff88; margin-bottom: 10px;">Player Movement:</h3>
        <ul style="margin: 0; padding-left: 20px;">
          <li><strong>WASD</strong> - Move around</li>
          <li><strong>Mouse</strong> - Look around</li>
          <li><strong>Space</strong> - Jump</li>
        </ul>
      </div>

      <div style="margin: 20px 0;">
        <h3 style="color: #ffff88; margin-bottom: 10px;">Vehicle Interaction:</h3>
        <ul style="margin: 0; padding-left: 20px;">
          <li><strong>E</strong> - Enter vehicle (when close to one)</li>
          <li><strong>E</strong> - Exit vehicle (when inside)</li>
        </ul>
      </div>

      <div style="margin: 20px 0;">
        <h3 style="color: #ffff88; margin-bottom: 10px;">Vehicle Controls:</h3>
        <ul style="margin: 0; padding-left: 20px;">
          <li><strong>W</strong> - Accelerate</li>
          <li><strong>S</strong> - Reverse</li>
          <li><strong>A/D</strong> - Steer left/right</li>
          <li><strong>Space</strong> - Brake</li>
          <li><strong>F</strong> - Flip vehicle upright</li>
        </ul>
      </div>

      <p style="margin: 20px 0;">The panel (top right) resets the cars and shows the driven car's speed. Ahead: ramps,
      rolling bumps, speed bumps and a trigger gate.</p>

      <button id="dismissControlsBtn" style="
        display: block;
        margin: 20px auto 0;
        padding: 10px 20px;
        background: #00ff88;
        color: black;
        border: none;
        border-radius: 5px;
        font-size: 16px;
        font-weight: bold;
        cursor: pointer;
      ">Got it!</button>
    `;

    // Add to the game container
    this.container.appendChild(this.controlsUI);

    // Add dismiss functionality
    const dismissBtn = this.controlsUI.querySelector('#dismissControlsBtn') as HTMLButtonElement;
    dismissBtn.addEventListener('click', () => {
      this.dismissControlsUI();
    });

    // Also allow dismissing with Escape key
    const handleKeyPress = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        this.dismissControlsUI();
        document.removeEventListener('keydown', handleKeyPress);
      }
    };
    document.addEventListener('keydown', handleKeyPress);
  }

  private dismissControlsUI(): void {
    if (this.controlsUI) {
      this.controlsUI.remove();
      this.controlsUI = null;
    }
  }

  public override destroy(): void {
    super.destroy();
    this.dismissControlsUI();
    this.panel.dispose();
  }
}
