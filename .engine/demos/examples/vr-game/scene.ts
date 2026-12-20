import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { VRAttachableCube } from './VRAttachableCube.js';
import { VRInteractableCylinder } from './VRInteractableCylinder.js';
import { VRPressableButtonNode } from './VRPressableButton.js';
import { VRRifleNode } from './VRRifleNode.js';

// ============================================================================
// SCENE CREATION
// ============================================================================

/**
 * Creates the complete VR demo scene with all interactive objects
 */
export function createVRScene(world: ENGINE.World): void {
  createGround(world);
  createAttachableObjects(world);
  createInteractables(world);
  createRifle(world);
  createEnvironmentObjects(world);
}

/**
 * Creates the ground plane with physics
 */
function createGround(world: ENGINE.World): void {
  ENGINE.GameBuilder.createDefaultGround(world);
}

/**
 * Creates VR attachable objects (cubes and sphere)
 */
function createAttachableObjects(world: ENGINE.World): void {
  // Create VR attachable cubes in a circle
  const cubeColors = [0xff0000, 0x00ff00, 0x0000ff, 0xffff00, 0xff00ff, 0x00ffff];
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    const cube = VRAttachableCube.create({
      color: cubeColors[i],
      position: new THREE.Vector3(
        Math.cos(angle) * 3,
        1,
        Math.sin(angle) * 3
      )
    });
    world.add(cube);
  }
}

/**
 * Creates VR interactable-only objects
 */
function createInteractables(world: ENGINE.World): void {
  const cylinder = VRInteractableCylinder.create({ position: new THREE.Vector3(-2, 1, -2) });
  world.add(cylinder);

  // Simple pressable button at a console position
  const button = VRPressableButtonNode.create({
    position: new THREE.Vector3(1, 1.2, -1),
  });
  button.setOnPressed(() => {
    console.log('[VRPressableButton] Pressed');
  });
  world.add(button);
}

/**
 * Creates the rifle that can be picked up
 */
function createRifle(world: ENGINE.World): void {
  const rifle = VRRifleNode.create();
  rifle.position.set(2, 1.5, -1);
  world.add(rifle);
}

/**
 * Creates environment objects for reference and atmosphere
 */
function createEnvironmentObjects(world: ENGINE.World): void {
  // Create pillars for reference
  for (let i = 0; i < 4; i++) {
    const pillar = ENGINE.MeshNode.create({
      isRoot: true,
      geometry: new THREE.CylinderGeometry(0.3, 0.3, 4, 8),
      material: new THREE.MeshStandardMaterial({
        color: 0x888888,
        roughness: 0.6,
        metalness: 0.8
      })
    });
    const angle = (i / 4) * Math.PI * 2;
    pillar.position.set(
      Math.cos(angle) * 8,
      2,
      Math.sin(angle) * 8
    );
    world.add(pillar);
  }
}
