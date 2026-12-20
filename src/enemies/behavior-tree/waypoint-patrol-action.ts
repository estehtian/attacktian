/**
 * WaypointPatrolAction - patrol by picking random editor-placed waypoints,
 * sampling a navmesh-valid point inside each waypoint's radius, and moving there.
 *
 * Enemies walk on patrol at `ENEMY.patrolSpeed` and run at `ENEMY.chaseSpeed` once it ends.
 *
 * Registered as JSON node type "WaypointPatrol".
 */

import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { ENEMY } from '../../const.js';
import { EnemyPatrolWaypointNode } from '../enemy-patrol-waypoint-node.js';
import { FpsEnemyPawn } from '../fps-enemy-pawn.js';

import type { INavigationServer } from '@gnsx/genesys.js';

export interface WaypointPatrolActionOptions extends ENGINE.BehaviorActionOptions {
  /** Minimum dwell time (seconds) at each reached point. */
  minWaitTime?: number;
  /** Maximum dwell time (seconds) at each reached point. */
  maxWaitTime?: number;
  /** Arrival distance passed to the movement component. */
  stopDistance?: number;
}

type PatrolState = 'moving' | 'waiting';

/** If the NPC hasn't moved at least this far within STUCK_TIMEOUT_SEC while "moving", treat it as stuck. */
const STUCK_MIN_PROGRESS_DIST = 0.3;
const STUCK_TIMEOUT_SEC = 2.5;
/** Retry delay when no waypoint move could be issued, seconds. */
const RETRY_MOVE_SEC = 1;

export class WaypointPatrolAction extends ENGINE.BehaviorAction {
  private readonly minWaitTime: number;
  private readonly maxWaitTime: number;
  private readonly stopDistance: number;

  private movement: ENGINE.NpcMovementNode | null = null;
  private nav: INavigationServer | null = null;
  private lastWaypoint: EnemyPatrolWaypointNode | null = null;

  private state: PatrolState = 'moving';
  /** World game time (seconds) when the current dwell ends. */
  private waitUntilSec: number = 0;

  /**
   * Stuck-detection: `_hasReachedDestination()` only checks distance once
   * `pathLen <= 1`, so if the underlying NpcMovementNode stops making
   * progress (collision snag, a frame-rate hitch during load leaving the
   * character controller wedged, etc.) while still mid-path, Patrol would
   * otherwise wait forever for a "reached" that never comes. Track last
   * meaningful progress and force a re-issue if none happens for too long.
   */
  private lastProgressCheckSec: number = 0;
  private lastProgressPos: THREE.Vector3 | null = null;

  constructor(options: WaypointPatrolActionOptions = {}) {
    super({ name: 'WaypointPatrol', ...options });
    this.minWaitTime = options.minWaitTime ?? 1.0;
    this.maxWaitTime = options.maxWaitTime ?? 2.5;
    this.stopDistance = options.stopDistance ?? 1.5;
  }

  protected override onInitialize(blackboard: ENGINE.Blackboard): void {
    const owner = this.getOwner(blackboard);
    if (!owner) return;

    this.movement = owner.getNode(ENGINE.NpcMovementNode);
    if (!this.movement) {
      console.warn('WaypointPatrolAction: No NpcMovementNode on actor');
    }

    const world = owner.getWorld();
    this.nav = world?.gameLoop?.navigationServer ?? null;
  }

  protected override onEnter(blackboard: ENGINE.Blackboard): void {
    this.movement?.setTargetActor(null);
    this.movement?.stop();
    if (this.movement) this.movement.maxSpeed = ENEMY.patrolSpeed;

    const owner = this.getOwner(blackboard);
    if (owner instanceof FpsEnemyPawn) {
      owner.aiController?.reset();
    }

    if (!this.issueNextMove()) {
      this.state = 'waiting';
      this.waitUntilSec = this.now() + RETRY_MOVE_SEC;
    }
  }

  protected override async onUpdate(
    _blackboard: ENGINE.Blackboard,
    _deltaTime: number,
  ): Promise<ENGINE.BehaviorStatus> {
    if (!this.movement) return ENGINE.BehaviorStatus.Failure;

    const now = this.now();

    if (this.state === 'moving') {
      if (this.hasReachedDestination()) {
        this.movement.stop();
        this.state = 'waiting';
        // The world's seeded gameplay stream, so a seeded world replays the same patrol.
        const random = this.movement.getWorld()?.random;
        const dwell = random ? random.range(this.minWaitTime, this.maxWaitTime) : this.minWaitTime;
        this.waitUntilSec = now + dwell;
        return ENGINE.BehaviorStatus.Running;
      }

      this.checkStuckAndMaybeRecover(now);
      return ENGINE.BehaviorStatus.Running;
    }

    if (now >= this.waitUntilSec) {
      if (!this.issueNextMove()) {
        this.waitUntilSec = now + RETRY_MOVE_SEC;
      }
    }
    return ENGINE.BehaviorStatus.Running;
  }

  protected override onExit(_blackboard: ENGINE.Blackboard): void {
    this.movement?.stop();
    if (this.movement) this.movement.maxSpeed = ENEMY.chaseSpeed;
    this.state = 'moving';
    this.lastProgressPos = null;
  }

  /** World game time in seconds: stops while paused, so a pause never counts as dwell or stuck time. */
  private now(): number {
    return this.movement?.getWorld()?.gameTime ?? 0;
  }

  /** Returns true if a stuck recovery was triggered this tick (already re-issued a move). */
  private checkStuckAndMaybeRecover(nowSec: number): boolean {
    const owner = this.movement?.getRoot();
    const pos = owner?.getWorldPosition();
    if (!pos) return false;

    if (!this.lastProgressPos) {
      this.lastProgressPos = pos;
      this.lastProgressCheckSec = nowSec;
      return false;
    }

    const movedDist = pos.distanceTo(this.lastProgressPos);
    if (movedDist >= STUCK_MIN_PROGRESS_DIST) {
      this.lastProgressPos = pos;
      this.lastProgressCheckSec = nowSec;
      return false;
    }

    const stuckForSec = nowSec - this.lastProgressCheckSec;
    if (stuckForSec < STUCK_TIMEOUT_SEC) return false;

    this.movement?.stop();
    this.lastProgressPos = null;
    if (!this.issueNextMove()) {
      this.state = 'waiting';
      this.waitUntilSec = nowSec + RETRY_MOVE_SEC;
    }
    return true;
  }

  private hasReachedDestination(): boolean {
    if (!this.movement) return true;

    const pathLen = this.movement.getPathLength();
    if (pathLen > 1) return false;
    if (pathLen === 0) {
      return true;
    }

    const path = this.movement.getCurrentPath();
    const owner = this.movement.getRoot();
    if (!owner || path.length === 0) return true;

    const pos = owner.getWorldPosition();
    const toDest = path[0].clone().sub(pos);
    toDest.y = 0;
    const dist = toDest.length();
    const stopDist = this.movement.getStopDistance();
    return dist <= stopDist;
  }

  private issueNextMove(): boolean {
    if (!this.movement) return false;

    const world = this.movement.getWorld();
    if (!world) return false;

    const waypoints = world.getNodes(EnemyPatrolWaypointNode);
    if (waypoints.length === 0) {
      console.warn('WaypointPatrolAction: No EnemyPatrolWaypointNode actors in scene');
      return false;
    }

    if (!this.nav) {
      this.nav = world.gameLoop?.navigationServer ?? null;
    }

    const waypoint = this.pickRandomWaypoint(world.random, waypoints);
    if (!waypoint) return false;

    const center = waypoint.getWorldPosition();
    let dest: THREE.Vector3 | null = null;

    if (this.nav?.isReady()) {
      dest = this.nav.getRandomReachablePoint(center, waypoint.radius);
    }

    // Nav missing / not ready / sample failed — still walk toward the waypoint.
    if (!dest) {
      const angle = world.random.range(0, Math.PI * 2);
      const radius = world.random.range(0, Math.max(0.5, waypoint.radius));
      dest = center.clone();
      dest.x += Math.cos(angle) * radius;
      dest.z += Math.sin(angle) * radius;
    }

    this.lastWaypoint = waypoint;
    this.movement.setStopDistance(this.stopDistance);
    this.movement.setTargetPosition(dest, this.stopDistance);

    if (this.movement.getPathLength() === 0) {
      this.movement.setPath([dest], false);
    }

    if (this.movement.getPathLength() === 0) {
      return false;
    }

    this.state = 'moving';
    this.lastProgressPos = null;
    this.lastProgressCheckSec = this.now();
    return true;
  }

  private pickRandomWaypoint(
    random: ENGINE.World['random'],
    waypoints: EnemyPatrolWaypointNode[],
  ): EnemyPatrolWaypointNode | null {
    if (waypoints.length === 0) return null;
    if (waypoints.length === 1) return waypoints[0];

    const candidates = this.lastWaypoint
      ? waypoints.filter(wp => wp !== this.lastWaypoint)
      : waypoints;

    const pool = candidates.length > 0 ? candidates : waypoints;
    return random.pick(pool) ?? null;
  }
}

ENGINE.BehaviorTreeLoader.registerNodeType('WaypointPatrol', WaypointPatrolAction);
