/**
 * Root scene node that `VRPawn` treats as a hover target for hand rays: it calls the optional `onVRHoverStart`,
 * `onVRHover` and `onVRHoverEnd` hooks on it. The constructor sets `isRoot = true`.
 *
 * @gotcha Hover hooks fire only if the node has a collider and a `VRGrabbableNode` or `VRInteractableNode` child; a
 * plain `VRNode` is never a hover target.
 * @see VRBaseNode - child-node base class for VR behaviours; `VRPawn` calls its hover hooks too.
 *
 * @module
 */

import { SceneNode, type SceneNodeOptions } from '../nodes/SceneNode.js';
import { EngineClass } from '../systems/ClassRegistry.js';

import type * as THREE from 'three';

/**
 * Options for VRNode
 *
 * Public: the 18 to 19 migration guide renames `VRActorOptions` to this.
 *
 * @public
 */
export interface VRNodeOptions extends SceneNodeOptions {
  // No VR-specific options yet
}

/**
 * Root scene node that `VRPawn` treats as a hover target for hand rays: it calls the optional `onVRHoverStart`,
 * `onVRHover` and `onVRHoverEnd` hooks on it. The constructor sets `isRoot = true`.
 *
 * @public @derived extends-base
 */
@EngineClass('VRNode')
export class VRNode extends SceneNode {
  constructor() {
    super();
    this.isRoot = true;
  }


  /** Called when the VR pawn's target ray starts hovering this node */
  public onVRHoverStart?(hand: 'left' | 'right', point: THREE.Vector3): void;

  /** Called each frame while the VR pawn's target ray is hovering this node */
  public onVRHover?(hand: 'left' | 'right', point: THREE.Vector3): void;

  /** Called when the VR pawn's target ray stops hovering this node */
  public onVRHoverEnd?(hand: 'left' | 'right'): void;
}
