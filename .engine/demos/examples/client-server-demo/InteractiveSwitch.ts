import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { IInteractable, INTERACTABLE_TAG } from './IInteractable.js';
import { InteractiveDoor } from './InteractiveDoor.js';


//=================================================================================================
// TIER 2: Interactive Switch - Static replaceable object with color change
//=================================================================================================

@ENGINE.GameClass()
export class InteractiveSwitch extends ENGINE.SceneNode implements IInteractable {
  constructor() {
    super();
    this.isRoot = true;
    // Set here, not in initialize: the switch is loaded from the scene, which skips initialize.
    this.replicated = true;
  }

  // IInteractable tag
  [INTERACTABLE_TAG] = true as const;

  // Demos are not scanned by the property metadata generator, so the `net` blocks are written by hand.
  @ENGINE.property({ default: false, replicate: true, net: { netType: 'bool' } })
  private isActivated: boolean = false;

  // Test node reference replication - this door will be controlled by the switch
  @ENGINE.property({ replicate: true, net: { netType: 'nodeRef', nullable: true } })
  private linkedDoor: InteractiveDoor | null = null;

  private testTimer: number = 0;

  public override initialize(options?: ENGINE.SceneNodeOptions): void {
    super.initialize({
      ...options,
      children: [ENGINE.MeshNode.create({
        name: 'SwitchMesh',
        geometry: new THREE.BoxGeometry(0.5, 0.5, 0.1),
        material: new THREE.MeshStandardMaterial({
          color: 0xff0000, // Red = off
          emissive: 0x330000,
          emissiveIntensity: 0.5
        }),
      })]
    });
  }

  public override beginPlay(): boolean {
    if (!super.beginPlay()) {
      return false;
    }
    this.updateVisuals();

    return true;
  }

  // IInteractable implementation
  public interact(): void {
    if (!this.hasAuthority()) return;
    this.toggle();
  }

  public toggle(): void {
    this.isActivated = !this.isActivated;
    this.updateVisuals();
    console.log(`[InteractiveSwitch] Switch is now ${this.isActivated ? 'ON' : 'OFF'}`);

    // Also toggle the linked door if set
    if (this.linkedDoor) {
      this.linkedDoor.toggle();
      console.log('[InteractiveSwitch] Toggled linked door');
    }
  }

  public setLinkedDoor(door: InteractiveDoor | null): void {
    this.linkedDoor = door;
    console.log('[InteractiveSwitch] Linked door set to:', door?.constructor.name);
  }

  public getIsActivated(): boolean {
    return this.isActivated;
  }

  public onRepIsActivated(): void {
    this.updateVisuals();
  }

  public onRepLinkedDoor(): void {
    console.log('[InteractiveSwitch] Linked door replicated:', this.linkedDoor?.constructor.name, this.linkedDoor?.uuid);

    // Update visuals to show the link is established
    this.updateVisuals();

    // Test: Try to toggle the linked door from the client side
    if (this.linkedDoor) {
      console.log(`[InteractiveSwitch] CLIENT: Linked door is ${this.linkedDoor.getIsOpen() ? 'OPEN' : 'CLOSED'}`);
    }
  }

  public override tickPrePhysics(deltaTime: number): void {
    super.tickPrePhysics(deltaTime);

    // Client-side test: Periodically log the linked door state to verify the reference works
    if (ENGINE.NetRuntime.isClient() && this.linkedDoor) {
      this.testTimer += deltaTime;
      if (this.testTimer >= 5) {
        this.testTimer = 0;
        console.log(`[InteractiveSwitch] CLIENT TEST: Can access linked door! Door is ${this.linkedDoor.getIsOpen() ? 'OPEN' : 'CLOSED'}, rotation=${this.linkedDoor.getCurrentRotation().toFixed(2)}`);
      }
    }
  }

  /** The mesh's material, whether the mesh came from {@link initialize} or from the scene file. */
  private findMaterial(): THREE.MeshStandardMaterial | null {
    let found: THREE.MeshStandardMaterial | null = null;
    this.traverse((object) => {
      if (!found && object instanceof ENGINE.MeshNode && object.material instanceof THREE.MeshStandardMaterial) {
        found = object.material;
      }
    });
    return found;
  }

  private updateVisuals(): void {
    const material = this.findMaterial();
    if (!material) return;

    if (this.isActivated) {
      material.color.setHex(0x00ff00); // Green = on
      material.emissive.setHex(0x003300);
    } else {
      material.color.setHex(0xff0000); // Red = off
      material.emissive.setHex(0x330000);
    }

    // Add blue tint if linked to a door (visual confirmation of node ref replication)
    if (this.linkedDoor) {
      material.emissive.setHex(0x000033); // Blue tint
      material.emissiveIntensity = 0.8;
    }
  }
}
