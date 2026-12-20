import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

export interface VRPressableButtonOptions {
  baseSize?: THREE.Vector3; // console base size
  plungerSize?: THREE.Vector3; // button size
  surfaceY?: number; // local Y at contact plane (relative to parent)
  restingY?: number; // local Y when unpressed
  fullPressDistance?: number; // max travel distance (positive number)
  recoverySpeed?: number; // m/s toward resting
}

export interface VRPressableButtonNodeOptions extends ENGINE.SceneNodeOptions, VRPressableButtonOptions {}

export class VRPressableButtonNode extends ENGINE.SceneNode {
  constructor() {
    super();
    this.isRoot = true;
  }



  private base: ENGINE.MeshNode | null = null;
  private plunger: ENGINE.MeshNode | null = null;
  private contactZone: ENGINE.TriggerZoneNode | null = null;

  private baseSize: THREE.Vector3 = new THREE.Vector3(0.5, 0.12, 0.15);
  private plungerSize: THREE.Vector3 = new THREE.Vector3(0.08, 0.1, 0.08);
  private surfaceY: number = 0.05;
  private restingY: number = 0.04;
  private fullPressDistance: number = 0.02;
  private recoverySpeed: number = 0.4;
  private pressedFired = false;
  private onPressed?: () => void;

  public override initialize(options?: VRPressableButtonNodeOptions): void {
    super.initialize(options);

    if (options?.baseSize) this.baseSize = options.baseSize;
    if (options?.plungerSize) this.plungerSize = options.plungerSize;
    this.surfaceY = options?.surfaceY ?? this.surfaceY;
    this.restingY = options?.restingY ?? this.restingY;
    this.fullPressDistance = options?.fullPressDistance ?? this.fullPressDistance;
    this.recoverySpeed = options?.recoverySpeed ?? this.recoverySpeed;

    // Base
    this.base = ENGINE.MeshNode.create({
      name: 'ButtonBase',
      geometry: new THREE.BoxGeometry(this.baseSize.x, this.baseSize.y, this.baseSize.z),
      material: new THREE.MeshStandardMaterial({ color: 0x595959 }),
      physicsOptions: {
        motionType: ENGINE.PhysicsMotionType.Static,
        generateCollisionEvents: false
      }
    });
    this.add(this.base);

    // Plunger (kinematic in local Y; no physics)
    this.plunger = ENGINE.MeshNode.create({
      name: 'ButtonPlunger',
      geometry: new THREE.BoxGeometry(this.plungerSize.x, this.plungerSize.y, this.plungerSize.z),
      material: new THREE.MeshStandardMaterial({ color: 0x355c7d }),
      physicsOptions: { enabled: false }
    });
    this.plunger.position.set(0, this.restingY, 0);
    this.base.add(this.plunger);

    // Contact zone above the plunger cap (trigger only)
    this.contactZone = ENGINE.TriggerZoneNode.create({
      name: 'ButtonContactZone',
      scale: new THREE.Vector3(this.plungerSize.x * 1.2, this.plungerSize.y * 1.2, this.plungerSize.z * 1.2),
      enableStayEvents: true,
      position: new THREE.Vector3(0, this.restingY + (this.plungerSize.y * 0.5), 0),
      enableDebugVisualization: false
    });
    this.base.add(this.contactZone);

    // Tick each frame to update motion/state
    this.onTickPrePhysics.add((_comp, dt) => this.updateButton(dt));
  }

  public setOnPressed(callback: () => void): void {
    this.onPressed = callback;
  }

  private updateButton(deltaTime: number): void {
    if (!this.contactZone || !this.base || !this.plunger) return;

    // Gather overlapping nodes; find any with a fingertip pointer node name
    const overlapping = this.contactZone.getActorsInZone();
    let pressingDistance = 0;

    if (overlapping.length > 0) {
      for (const node of overlapping) {
        // Use node world position (assumes fingertip collider node root at tip)
        const tipWorld = node.getWorldPosition(new THREE.Vector3());
        // Convert to plunger parent local
        const local = this.base.worldToLocal(tipWorld.clone());
        const depth = this.surfaceY - local.y;
        if (depth > pressingDistance) pressingDistance = depth;
      }
    }

    if (pressingDistance > 0) {
      const targetY = THREE.MathUtils.clamp(
        this.restingY - pressingDistance,
        this.restingY - this.fullPressDistance,
        this.restingY
      );
      this.plunger.position.y = targetY;

      const fraction = (this.restingY - targetY) / this.fullPressDistance;
      if (fraction >= 0.99 && !this.pressedFired) {
        this.pressedFired = true;
        if (this.onPressed) this.onPressed();
      }
    } else {
      // Recover toward resting
      if (this.plunger.position.y < this.restingY) {
        this.plunger.position.y = Math.min(this.restingY, this.plunger.position.y + this.recoverySpeed * deltaTime);
      } else {
        this.plunger.position.y = this.restingY;
        this.pressedFired = false;
      }
    }
  }
}


