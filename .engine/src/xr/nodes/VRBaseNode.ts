/**
 * Base class for VR behaviour nodes (`VRGrabbableNode`, `VRInteractableNode`, `CanvasUINode`): declares optional hover
 * hooks and the VR editor icon. `VRPawn` calls the hooks on every `VRBaseNode` under the actor a hand ray hovers.
 *
 * @see VRNode - a root node that receives the same hover hooks.
 *
 * @module
 */

import { SceneNode } from '../../nodes/SceneNode.js';
import { EngineClass } from '../../systems/ClassRegistry.js';

import type { SceneNodeOptions } from '../../nodes/SceneNode.js';
import type * as THREE from 'three';

/** @public @derived reachable */
export interface VRBaseNodeOptions extends SceneNodeOptions {}

/**
 * Base class for VR behaviour nodes (`VRGrabbableNode`, `VRInteractableNode`, `CanvasUINode`): declares optional hover
 * hooks and the VR editor icon. `VRPawn` calls the hooks on every `VRBaseNode` under the actor a hand ray hovers.
 *
 * @public @derived extends-base
 */
@EngineClass('VRBaseNode')
export class VRBaseNode extends SceneNode {



  // Optional hooks: undefined by default, define them in subclasses as needed
  public onVRHoverStart?(hand: 'left' | 'right', point: THREE.Vector3): void;
  public onVRHover?(hand: 'left' | 'right', point: THREE.Vector3): void;
  public onVRHoverEnd?(hand: 'left' | 'right'): void;

  public override getEditorClassIcon(): string | null {
    return 'Icon_Vr';
  }
}
