/**
 * HitscanShootAction - stand, face the target and shoot it with the weapon in hand (any
 * loadout weapon; the engine's `Shoot` action only drives projectile weapons).
 *
 * Registered as JSON node type "HitscanShoot". Sight and range are its attached
 * conditions in the tree JSON, re-checked on every tick.
 */

import * as ENGINE from '@gnsx/genesys.js';
import type * as THREE from 'three';

import { FpsEnemyPawn } from '../fps-enemy-pawn.js';

export class HitscanShootAction extends ENGINE.BehaviorAction {
  constructor(options: ENGINE.BehaviorActionOptions = {}) {
    super({ name: 'HitscanShoot', ...options });
  }

  protected override onInitialize(): void {}

  protected override async onUpdate(blackboard: ENGINE.Blackboard, _deltaTime: number): Promise<ENGINE.BehaviorStatus> {
    const controller = this.controller(blackboard);
    // The nearest living player, picked again on every tick.
    const player = blackboard.getValue<ENGINE.SceneNode>('PlayerActor');
    const playerPos = blackboard.getValue<THREE.Vector3>('PlayerPosition');
    if (!controller || !player || !playerPos) return ENGINE.BehaviorStatus.Failure;

    controller.engage(player);
    controller.faceTarget(playerPos);
    controller.requestFire();
    return ENGINE.BehaviorStatus.Running;
  }

  protected override onExit(blackboard: ENGINE.Blackboard): void {
    this.controller(blackboard)?.reset();
  }

  private controller(blackboard: ENGINE.Blackboard): FpsEnemyPawn['aiController'] {
    const owner = this.getOwner(blackboard);
    return owner instanceof FpsEnemyPawn ? owner.aiController : null;
  }
}

ENGINE.BehaviorTreeLoader.registerNodeType('HitscanShoot', HitscanShootAction);
