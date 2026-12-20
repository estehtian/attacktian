import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';


//=================================================================================================
// TIER 2: Interactive Door - Static replaceable object
// Both server and client have this in their world file; server adopts client copy and syncs state
//=================================================================================================

@ENGINE.GameClass()
export class InteractiveDoor extends ENGINE.SceneNode {
  constructor() {
    super();
    this.isRoot = true;
    // Set here, not in initialize: the door is loaded from the scene, which skips initialize.
    this.replicated = true;
  }

  // Demos are not scanned by the property metadata generator, so the `net` blocks are written by hand.
  @ENGINE.property({ replicate: true, hidden: true, transient: true, net: { netType: 'bool' } })
  private isOpen: boolean = false;

  @ENGINE.property({ replicate: true, hidden: true, transient: true, net: { netType: 'float' } })
  private currentRotation: number = 0;

  private openRotation: number = -Math.PI / 2; // -90 degrees (opens inward)

  public override initialize(options?: ENGINE.SceneNodeOptions): void {
    super.initialize({
      ...options,
      children: [ENGINE.MeshNode.create({
        name: 'DoorMesh',
        position: new THREE.Vector3(1, 0, 0),
        geometry: new THREE.BoxGeometry(2, 3, 0.2),
        material: new THREE.MeshStandardMaterial({
          color: 0x8B4513, // Brown wood color
          roughness: 0.8
        }),
        castShadow: true,
        receiveShadow: true,
      })]
    });
  }

  public toggle(): void {
    this.isOpen = !this.isOpen;
    console.log(`[InteractiveDoor] Door is now ${this.isOpen ? 'OPEN' : 'CLOSED'}`);
  }

  public getIsOpen(): boolean {
    return this.isOpen;
  }

  public getCurrentRotation(): number {
    return this.currentRotation;
  }

  public onRepCurrentRotation(): void {
    this.updateVisuals();
  }

  public updateVisuals(): void {
    this.rotation.y = this.currentRotation;
  }

  public override tickPrePhysics(deltaTime: number): void {
    super.tickPrePhysics(deltaTime);

    // Only animate on authority (server) - clients receive replicated rotation
    if (this.hasAuthority()) {
      const targetRotation = this.isOpen ? this.openRotation : 0;
      const rotationSpeed = 3 * deltaTime;

      if (Math.abs(targetRotation - this.currentRotation) > 0.01) {
        this.currentRotation += Math.sign(targetRotation - this.currentRotation) * rotationSpeed;
        this.currentRotation = Math.min(0, Math.max(this.openRotation, this.currentRotation));
        this.updateVisuals();
      }
    }
  }
}
