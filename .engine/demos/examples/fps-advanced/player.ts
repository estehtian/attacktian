import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { WeaponInfoHUD } from './ui/weapon-hud.js';

import type { WeaponNode } from './weapons.js';

// ============================================================================
// PLAYER PAWN
// ============================================================================

// The main player pawn class.
@ENGINE.GameClass()
export class AdvancedFPSPlayerPawn extends ENGINE.DefaultCharacterPawn {

  public weaponNode: WeaponNode | null = null;
  private weaponHUD: WeaponInfoHUD | null = null;

  // eslint-disable-next-line custom/require-super-call -- this pawn uses its own camera offsets instead of the default third-person ones
  protected override getInitialCameraPositions(): {
    pivotPosition: THREE.Vector3;
    cameraPosition: THREE.Vector3;
  } {
    const cameraPosition = new THREE.Vector3(0, ENGINE.CHARACTER_HEIGHT * 0.4, 0);
    return {
      pivotPosition: cameraPosition,
      cameraPosition: cameraPosition,
    };
  }

  // eslint-disable-next-line custom/require-super-call -- this pawn supplies its own animation setup instead of the default character animation
  protected override setupAnimationNode(): ENGINE.AnimationStateMachineNode | null {
    // FPS pawn has no animation
    return null;
  }

  // eslint-disable-next-line custom/require-super-call -- this pawn supplies its own visual instead of the default character mesh
  protected override setupVisualNode(): ENGINE.SceneNode | null {
    // The root mesh is the visual but hidden for first person
    return null;
  }

  public override beginPlay(): boolean {
    if (!super.beginPlay()) {
      return false;
    }
    // Create the weapon HUD when the pawn begins play
    const world = this.getWorld();
    if (world?.uiManager) {
      this.weaponHUD = new WeaponInfoHUD(world.uiManager, {
        position: 'bottom-right'
      });

      // Initialize with current weapon
      this.weaponHUD.setWeapon(this.weaponNode);
    }

    return true;
  }

  public setWeapon(weapon: WeaponNode | null): void {
    // Remove existing weapon if any
    if (this.weaponNode) {
      this.weaponNode.destroy();
    }

    // Set the new weapon
    this.weaponNode = weapon;

    // Add new weapon to camera
    if (weapon) {
      this.camera.add(weapon);
    }

    // Update HUD
    if (this.weaponHUD) {
      this.weaponHUD.setWeapon(weapon);
    }
  }

  public override destroy(): void {
    // Clean up the weapon HUD
    if (this.weaponHUD) {
      this.weaponHUD.destroy();
      this.weaponHUD = null;
    }

    super.destroy();
  }
}
