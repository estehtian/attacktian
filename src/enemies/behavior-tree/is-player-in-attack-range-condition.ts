/**
 * IsPlayerInAttackRange - Succeeds while the target is within the enemy's attack range,
 * which depends on the weapon in hand (`enemyAttackRange` in `src/const.ts`).
 * Registered as JSON condition type "IsPlayerInAttackRange".
 */

import * as ENGINE from '@gnsx/genesys.js';

import { FpsEnemyPawn } from '../fps-enemy-pawn.js';

export class IsPlayerInAttackRangeCondition extends ENGINE.ConditionEvaluator {
  constructor(options: ENGINE.ConditionEvaluatorOptions = {}) {
    super({ name: 'IsPlayerInAttackRange', ...options });
  }

  protected override async onEvaluate(blackboard: ENGINE.Blackboard): Promise<ENGINE.BehaviorStatus> {
    const owner = this.getOwner(blackboard);
    const distance = blackboard.getValue<number>('DistanceToPlayer');
    if (!(owner instanceof FpsEnemyPawn) || distance === undefined) return ENGINE.BehaviorStatus.Failure;
    return distance <= owner.attackRange ? ENGINE.BehaviorStatus.Success : ENGINE.BehaviorStatus.Failure;
  }
}

ENGINE.BehaviorTreeLoader.registerConditionType('IsPlayerInAttackRange', IsPlayerInAttackRangeCondition);
