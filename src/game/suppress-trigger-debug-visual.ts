/**
 * Suppress TriggerZone / CollisionShape debug draw for Play / PIE.
 *
 * CollisionShapeNode assigns MeshBasicMaterial wireframes and, while
 * `world.isEditorWorld` is true (typical PIE), `updateVisibility()` keeps them
 * un-hidden. MeshBasic → MeshBasicNodeMaterial under WebGPU postprocess MRT
 * then fails with empty `struct OutputType { }`.
 *
 * ArrowHelper cones also use MeshBasicMaterial — hide those too.
 */

import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

function isMeshBasicMaterial(mat: unknown): mat is THREE.MeshBasicMaterial {
  return !!mat && typeof mat === 'object' && (mat as THREE.MeshBasicMaterial).isMeshBasicMaterial === true;
}

function replaceMeshBasic(mat: THREE.Material): THREE.Material {
  const replacement = new THREE.MeshStandardMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
    color: 0x000000,
  });
  mat.dispose();
  return replacement;
}

/** Replace MeshBasic on a CollisionShape / TriggerZone so WebGPU MRT can compile. */
export function suppressTriggerZoneDebugVisual(trigger: ENGINE.CollisionShapeNode): void {
  trigger.enableDebugVisualization = false;
  trigger.selfHidden = true;
  trigger.visible = false;

  const mat = trigger.material;
  if (isMeshBasicMaterial(mat)) {
    trigger.material = replaceMeshBasic(mat);
  } else if (Array.isArray(mat)) {
    trigger.material = mat.map((entry) =>
      isMeshBasicMaterial(entry) ? replaceMeshBasic(entry) : entry,
    );
  }

  // setHiddenInGame is a no-op in editor worlds — drop camera layers directly.
  trigger.traverse((obj) => obj.layers.disableAll());
}

/** Hide ArrowHelper editor gizmos that ship MeshBasic cone materials. */
export function suppressArrowHelperDebugVisual(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.ArrowHelper)) return;
    obj.visible = false;
    obj.layers.disableAll();
    const coneMat = obj.cone?.material;
    if (isMeshBasicMaterial(coneMat)) {
      obj.cone.material = replaceMeshBasic(coneMat);
    }
  });
}

/**
 * World-wide PIE/play sweep: every CollisionShape MeshBasic + ArrowHelper cone.
 * Call after beginPlay (and again after mid-play spawns).
 */
export function suppressAllCollisionDebugVisuals(world: ENGINE.World): void {
  for (const shape of world.getNodes(ENGINE.CollisionShapeNode)) {
    suppressTriggerZoneDebugVisual(shape);
  }
  for (const root of world.children) {
    suppressArrowHelperDebugVisual(root);
  }
}
