/**
 * Marker node under a root with a collider that makes the root interactable by a `VRInteractNode` on the `VRPawn`:
 * holds the interaction range and button, and the `onInteract` delegate.
 *
 * @gotcha The root must be a `VRNode` with a collider: `VRPawn` only reports hover targets of that type, so on any
 * other root `onInteract` never fires.
 * @gotcha Nothing happens unless the `VRPawn` has a `VRInteractNode` child.
 * @see VRGrabbableNode - for roots the hand should pick up instead.
 *
 * @module
 */

import { EngineClass } from '../../systems/ClassRegistry.js';
import { Delegate } from '../../utils/Delegate.js';
import { property } from '../../utils/serialization/decorator.js';
import { XRButton } from '../VRControllerManager.js';

import { VRBaseNode } from './VRBaseNode.js';

import type { SceneNodeOptions } from '../../nodes/SceneNode.js';

/** @public @derived reachable */
export interface VRInteractableNodeOptions extends SceneNodeOptions {
  vrInteractionRange?: number;
  vrInteractionButton?: XRButton;
}

/**
 * Marker node under a root with a collider that makes the root interactable by a `VRInteractNode` on the `VRPawn`:
 * holds the interaction range and button, and the `onInteract` delegate.
 *
 * @public @derived extends-base
 */
@EngineClass('VRInteractableNode')
export class VRInteractableNode extends VRBaseNode {


  @property()
  public vrInteractionRange: number = 10;

  @property()
  public vrInteractionButton: XRButton = XRButton.Trigger;


  public override initialize(options?: VRInteractableNodeOptions): void {
    super.initialize(options);
    this.vrInteractionRange = options?.vrInteractionRange ?? this.vrInteractionRange;
    this.vrInteractionButton = options?.vrInteractionButton ?? this.vrInteractionButton;
  }



  public getVRInteractionRange(): number {
    return this.vrInteractionRange;
  }

  public getVRInteractionButton(): XRButton {
    return this.vrInteractionButton;
  }

  public onInteract: Delegate<[hand: 'left' | 'right'], boolean> = new Delegate();
}
