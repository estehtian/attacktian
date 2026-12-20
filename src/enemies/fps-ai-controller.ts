/**
 * FpsAIController - possesses an FpsEnemyPawn on the server (or in single player). The
 * behavior tree's actions call it to face, aim at and shoot the target.
 */

import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { FpsEnemyPawn } from './fps-enemy-pawn.js';

@ENGINE.GameClass()
export class FpsAIController extends ENGINE.Controller {
  private target: ENGINE.SceneNode | null = null;

  constructor() {
    super();
    this.setTransient(true);
  }

  public override isLocalController(): boolean {
    return false;
  }

  public override getPawn(): FpsEnemyPawn | null {
    const pawn = super.getPawn();
    return pawn instanceof FpsEnemyPawn ? pawn : null;
  }

  /** Fight `target` (raising the weapon the first time). */
  public engage(target: ENGINE.SceneNode): void {
    if (this.target === target) return;
    if (!this.target) this.getPawn()?.setAiming(true);
    this.target = target;
  }

  /** Turn toward a point. The movement node turns every tick; the tree only runs ten times a second. */
  public faceTarget(worldPos: THREE.Vector3): void {
    this.getPawn()?.getNode(ENGINE.NpcMovementNode)?.setLookAtTarget(worldPos);
  }

  public clearFacing(): void {
    const movement = this.getPawn()?.getNode(ENGINE.NpcMovementNode);
    movement?.clearLookAtTarget();
    movement?.addLookRightInput(0, true);
  }

  /** One shot at the target, if the weapon is ready (its fire interval still applies). */
  public requestFire(): void {
    const pawn = this.getPawn();
    const target = this.target;
    if (!pawn?.isWeaponReady() || !target) return;

    const { weapon } = pawn;
    const aimPoint = target.getWorldPosition(new THREE.Vector3());
    aimPoint.y += ENGINE.CHARACTER_HEIGHT * weapon.tuning.enemyAimHeight;
    weapon.setSpread(THREE.MathUtils.degToRad(weapon.tuning.enemySpreadDeg));
    weapon.tryFireAtTarget(aimPoint);
  }

  /** Stop fighting: lower the weapon and stop turning. */
  public reset(): void {
    this.getPawn()?.weapon.endFire();
    this.target = null;
    this.clearFacing();
    this.getPawn()?.setAiming(false);
  }
}
