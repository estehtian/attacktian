/**
 * Utility module of the `WorldCommands` namespace that builds root `SceneNode`s whose children are `MeshNode`s of
 * primitive shapes (cube, cone, cylinder, sphere, torus, capsule), and adds the roots to a world.
 *
 * @gotcha An unsupported `type` throws mid-call; roots built before it are already in the world.
 *
 * @remarks
 * Each primitive gets a fresh geometry. Without `color` it shares `MaterialUtils.DefaultMaterial`; with `color` it gets
 * a new `THREE.MeshStandardMaterial`. The root transform and `miscInfo` go on the root; each primitive's transform goes
 * on its own mesh.
 *
 * @module
 */
import * as THREE from 'three';

import { MaterialUtils } from '../materials.js';
import { SceneNode } from '../nodes/SceneNode.js';
import { MeshNode } from '../nodes/visual/MeshNode.js';

import type { ActorMiscInfo, Transform } from './common.js';
import type { World } from '../game/World.js';
import type { SceneNodeOptions } from '../nodes/SceneNode.js';
import type { MeshNodeOptions } from '../nodes/visual/MeshNode.js';


/** @public @derived namespace-member */
export enum PrimitiveType {
  Cube = 'cube',
  Cone = 'cone',
  Cylinder = 'cylinder',
  Sphere = 'sphere',
  Torus = 'torus',
  Capsule = 'capsule'
}

/** @public @derived namespace-member */
export interface PrimitiveArgs {
  type: string;
  transform?: Transform;
  color?: THREE.ColorRepresentation;
}

/** @public @derived namespace-member */
export interface PrimitiveRootArgs {
  primitives: PrimitiveArgs[];
  transform?: Transform;
  miscInfo?: ActorMiscInfo;
}

/** @public @derived namespace-member */
export function placePrimitives(args: {
  world: World;
  primitiveRoots: PrimitiveRootArgs[];
}): SceneNode[] {
  const roots: SceneNode[] = [];

  for (const primitiveRoot of args.primitiveRoots) {
    const primitiveComponents: MeshNode[] = [];
    for (const primitive of primitiveRoot.primitives) {
      let geometry: THREE.BufferGeometry;
      const primitiveType = primitive.type as PrimitiveType;
      switch (primitiveType) {
        case PrimitiveType.Cube:
          geometry = new THREE.BoxGeometry(1, 1, 1);
          break;
        case PrimitiveType.Cone:
          geometry = new THREE.ConeGeometry(0.5, 1, 32);
          break;
        case PrimitiveType.Cylinder:
          geometry = new THREE.CylinderGeometry(0.5, 0.5, 1, 32);
          break;
        case PrimitiveType.Sphere:
          geometry = new THREE.SphereGeometry(0.5, 32, 32);
          break;
        case PrimitiveType.Torus:
          geometry = new THREE.TorusGeometry(0.5, 0.2, 16, 100);
          break;
        case PrimitiveType.Capsule:
          geometry = new THREE.CapsuleGeometry(0.5, 1, 4, 8);
          break;
        default:
          throw new Error(`Unsupported primitive type: ${primitive.type}`);
      }

      let material = MaterialUtils.DefaultMaterial;
      if (primitive.color != null) {
        material = new THREE.MeshStandardMaterial({ color: primitive.color });
      }

      const meshOptions: MeshNodeOptions = {
        geometry,
        material,
      };

      const transform = primitive.transform;
      if (transform) {
        transform.position && (meshOptions.position = transform.position);
        transform.rotation && (meshOptions.rotation = transform.rotation);
        transform.scale && (meshOptions.scale = transform.scale);
      }

      const mesh = MeshNode.create(meshOptions);
      primitiveComponents.push(mesh);
    }

    const rootOptions: SceneNodeOptions = { isRoot: true };
    const rootTransform = primitiveRoot.transform;
    if (rootTransform) {
      if (rootTransform.position) rootOptions.position = rootTransform.position;
      if (rootTransform.rotation) rootOptions.rotation = rootTransform.rotation;
      if (rootTransform.scale) rootOptions.scale = rootTransform.scale;
    }

    // Keep root-level transform on the root and attach mesh primitives as children
    // (do not replace Prefab.rootNode / steal transform).
    const root = SceneNode.create(rootOptions);
    root.add(...primitiveComponents);


    if (primitiveRoot.miscInfo) {
      const { name, ...rest } = primitiveRoot.miscInfo;
      if (name) root.setName(name);
      Object.assign(root.editorData, rest);
    }

    args.world.add(root);
    roots.push(root);
  }

  return roots;
}
