/**
 * Scene node under a `VRPawn` that yaws the pawn by a fixed angle each time a controller axis is flicked past a
 * threshold. Registers as the pawn's input handler (priority 10) between `beginPlay` and `endPlay`.
 *
 * @gotcha The root must be a `VRPawn`; on any other root, or with the pawn's `enableSnapTurn` false, the node never
 * registers and silently does nothing.
 * @see VRTeleportNode - moves the pawn to an aimed point instead of rotating it.
 *
 * @remarks
 * Per hand, a snap fires when the axis magnitude exceeds `threshold`, `cooldownMs` has passed since that hand's last
 * snap, and the stick has been released since the last snap in the same direction. Release means the magnitude
 * dropped below a fixed 0.2, so a flick must return near centre before it can repeat. Positive axis values turn by
 * `-angleDeg`, negative values by `+angleDeg`. The handler returns true only on frames where it turned.
 *
 * @module
 */

import { SceneNode } from '../../nodes/SceneNode.js';
import { EngineClass } from '../../systems/ClassRegistry.js';
import { property } from '../../utils/serialization/decorator.js';
import { XRAxis } from '../VRControllerManager.js';
import { VRPawn } from '../VRPawn.js';

import type { SceneNodeOptions } from '../../nodes/SceneNode.js';
import type { IVRInputHandler } from '../VRPawn.js';

/** @public @derived reachable */
export interface VRSnapTurnOptions extends SceneNodeOptions {
  angleDeg?: number;
  threshold?: number;
  cooldownMs?: number;
  axis?: XRAxis;
  handedness?: 'left' | 'right' | 'any';
}

/**
 * Scene node under a `VRPawn` that yaws the pawn by a fixed angle each time a controller axis is flicked past a
 * threshold. Registers as the pawn's input handler (priority 10) between `beginPlay` and `endPlay`.
 *
 * @public @derived extends-base
 */
@EngineClass('VRSnapTurnNode')
export class VRSnapTurnNode extends SceneNode implements IVRInputHandler {


  /** Turn angle; replaced at `beginPlay` by the pawn's `snapTurnAngle` when that is set. */
  @property({ type: 'number', min: 1, max: 180, step: 1, unit: 'deg' })
  public angleDeg: number = 45;

  @property({ type: 'number', min: 0, max: 1, step: 0.01 })
  public threshold: number = 0.7;

  @property({ type: 'number', min: 0, max: 2000, step: 10, unit: 'ms' })
  public cooldownMs: number = 300;

  @property({ type: 'enum', options: Object.values(XRAxis) })
  public axis: XRAxis = XRAxis.ThumbstickX;

  @property()
  public handedness: 'left' | 'right' | 'any' = 'any';


  private pawn: VRPawn | null = null;
  private lastSnapTimeByHand: Map<'left' | 'right', number> = new Map();
  private armedDirectionByHand: Map<'left' | 'right', 0 | -1 | 1> = new Map();

  public override initialize(options?: VRSnapTurnOptions): void {
    super.initialize(options);
    this.angleDeg = options?.angleDeg ?? this.angleDeg;
    this.threshold = options?.threshold ?? this.threshold;
    this.cooldownMs = options?.cooldownMs ?? this.cooldownMs;
    this.axis = options?.axis ?? this.axis;
    this.handedness = options?.handedness ?? this.handedness;
  }



  public override beginPlay(): boolean {
    if (!super.beginPlay()) {
      return false;
    }
    const actor = this.getRoot();
    if (actor instanceof VRPawn && actor.enableSnapTurn) {
      this.pawn = actor;
      this.angleDeg = actor.snapTurnAngle ?? this.angleDeg;
      this.pawn.addVRInputHandler(this, 10);
    }

    return true;
  }

  public override endPlay(): boolean {
    if (!super.endPlay()) {
      return false;
    }
    if (this.pawn) {
      this.pawn.removeVRInputHandler(this);
    }
    this.pawn = null;
    return true;
  }

  public handleVRAxisChange(inputSource: XRInputSource, axis: XRAxis, value: number): boolean {
    if (!this.pawn) return false;
    if (axis !== this.axis) return false;

    const hand = inputSource.handedness as 'left' | 'right' | 'none';
    if (this.handedness !== 'any' && hand !== this.handedness) return false;
    if (hand === 'none') return false;

    const now = Date.now();
    const angle = Math.abs(this.angleDeg);

    const magnitude = Math.abs(value);
    const dir: 0 | -1 | 1 = value > 0 ? 1 : value < 0 ? -1 : 0;

    const armed = this.armedDirectionByHand.get(hand) ?? 0;
    if (magnitude < 0.2) {
      this.armedDirectionByHand.set(hand, 0);
      return false;
    }

    if (magnitude > this.threshold && dir !== 0) {
      const lastTime = this.lastSnapTimeByHand.get(hand) ?? 0;
      if ((now - lastTime) < this.cooldownMs) return false;
      if (armed === dir) return false;

      const degrees = dir > 0 ? -angle : angle;
      this.pawn.yawByDegrees(degrees);
      this.lastSnapTimeByHand.set(hand, now);
      this.armedDirectionByHand.set(hand, dir);
      return true;
    }

    return false;
  }
}
