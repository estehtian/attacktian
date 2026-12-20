/**
 * Scene node under a `VRPawn` that turns a controller button press on the hovered `VRInteractableNode` into its
 * `onInteract` delegate. Registers as the pawn's input handler (priority 0) between `beginPlay` and `endPlay`.
 *
 * @gotcha The root must be a `VRPawn`; on any other root the node never registers and silently does nothing.
 * @see VRGrabNode - grabs `VRGrabbableNode` roots instead of firing `onInteract`.
 *
 * @remarks
 * On a button-down of the matching hand it asks the pawn for the hover target of that hand (a `VRNode` root within
 * the `VRInteractableNode`'s range) and invokes `onInteract` with the hand when the button matches the interactable's
 * `getVRInteractionButton()`.
 *
 * @module
 */

import { SceneNode } from '../../nodes/SceneNode.js';
import { EngineClass } from '../../systems/ClassRegistry.js';
import { property } from '../../utils/serialization/decorator.js';
import { VRInteractableNode } from '../nodes/VRInteractableNode.js';
import { XRButton } from '../VRControllerManager.js';
import { VRPawn } from '../VRPawn.js';

import type { SceneNodeOptions } from '../../nodes/SceneNode.js';
import type { IVRInputHandler } from '../VRPawn.js';


/** @public @derived reachable */
export interface VRInteractOptions extends SceneNodeOptions {
  button?: XRButton;
  handedness?: 'left' | 'right' | 'any';
}

/**
 * Scene node under a `VRPawn` that turns a controller button press on the hovered `VRInteractableNode` into its
 * `onInteract` delegate. Registers as the pawn's input handler (priority 0) between `beginPlay` and `endPlay`.
 *
 * @public @derived extends-base
 */
@EngineClass('VRInteractNode')
export class VRInteractNode extends SceneNode implements IVRInputHandler {
  /**
   * @gotcha Only used when the hovered node has no `VRInteractableNode`; otherwise its `getVRInteractionButton()`
   * decides.
   */
  @property()
  public button: XRButton = XRButton.Trigger;

  @property()
  public handedness: 'left' | 'right' | 'any' = 'any';


  private pawn: VRPawn | null = null;

  public override initialize(options?: VRInteractOptions): void {
    super.initialize(options);
    this.button = options?.button ?? this.button;
    this.handedness = options?.handedness ?? this.handedness;
  }



  public override beginPlay(): boolean {
    if (!super.beginPlay()) {
      return false;
    }
    const actor = this.getRoot();
    if (actor instanceof VRPawn) {
      this.pawn = actor;
      this.pawn.addVRInputHandler(this);
    }

    return true;
  }

  public override endPlay(): boolean {
    if (!super.endPlay()) {
      return false;
    }
    if (this.pawn) this.pawn.removeVRInputHandler(this);
    this.pawn = null;
    return true;
  }

  /**
   * @gotcha Returns true for any hovered `VRNode` root, even one without a `VRInteractableNode`, so lower-priority
   * handlers never see the press.
   */
  public handleVRButtonDown(inputSource: XRInputSource, button: XRButton, _value: number): boolean {
    const pawn = this.pawn; if (!pawn) return false;
    const hand = inputSource.handedness as 'left' | 'right' | 'none';
    if (hand === 'none') return false;

    if (this.handedness !== 'any' && hand !== this.handedness) return false;

    const target = pawn.getHoverTarget(hand as 'left' | 'right');
    if (!target) return false;

    const actor = target.actor;
    const comp = actor.getNode(VRInteractableNode) ?? null;

    const requiredButton = comp ? comp.getVRInteractionButton() : this.button;
    if (button !== requiredButton) return false;

    comp?.onInteract.invoke(hand);
    return true;
  }
}
