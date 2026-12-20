/**
 * FpsMovementNode - CharacterMovementNode that carries sprint / crouch as custom
 * move flags. Online, the owning client sends the flags with each move and the
 * server steps that move at the same speed, so sprinting never rubber-bands.
 * Standalone applies the same flags every step.
 *
 * Game code sets `shouldSprint` / `shouldCrouch`; never write `speedModifier` directly.
 */

import * as ENGINE from '@gnsx/genesys.js';

import { PLAYER } from '../const.js';

@ENGINE.GameClass()
export class FpsMovementNode extends ENGINE.CharacterMovementNode {

  /** Held sprint input (owning client; on the server it comes from each move). */
  public shouldSprint: boolean = false;
  /** Crouch toggle (owning client; on the server it comes from each move). */
  public shouldCrouch: boolean = false;
  public sprintSpeedScale: number = PLAYER.sprintSpeed / PLAYER.walkSpeed;
  public crouchSpeedScale: number = PLAYER.crouchSpeed / PLAYER.walkSpeed;

  protected override getCustomMoveFlags(): number {
    return encodeStanceFlags(this.shouldSprint, this.shouldCrouch);
  }

  protected override applyCustomMoveFlags(flags: number): void {
    const stance = decodeStanceFlags(flags);
    this.shouldSprint = stance.isSprinting;
    this.shouldCrouch = stance.isCrouching;
    this.speedModifier = stanceSpeedScale(flags, this.sprintSpeedScale, this.crouchSpeedScale);
  }
}

// ── Stance flags (pure, tested) ───────────────────────────────────────────────────────────

export const SPRINT_FLAG = 1;
export const CROUCH_FLAG = 2;

export interface StanceFlags {
  isSprinting: boolean;
  isCrouching: boolean;
}

export function encodeStanceFlags(isSprinting: boolean, isCrouching: boolean): number {
  return (isSprinting ? SPRINT_FLAG : 0) | (isCrouching ? CROUCH_FLAG : 0);
}

export function decodeStanceFlags(flags: number): StanceFlags {
  return {
    isSprinting: (flags & SPRINT_FLAG) !== 0,
    isCrouching: (flags & CROUCH_FLAG) !== 0,
  };
}

/** Speed scale for a move's flags. Sprint wins over crouch; neither is 1. */
export function stanceSpeedScale(flags: number, sprintScale: number, crouchScale: number): number {
  const { isSprinting, isCrouching } = decodeStanceFlags(flags);
  if (isSprinting) return sprintScale;
  if (isCrouching) return crouchScale;
  return 1;
}

// ── Jump height (pure, tested) ────────────────────────────────────────────────────────────

/** Default character gravity, m/s² (physics gravity 9.81 × simulatedGravityScale 5). */
export const CHARACTER_GRAVITY = 9.81 * 5;

/** Take-off speed (m/s) that reaches `heightMetres` at the apex. 0 for a non-positive height. */
export function jumpSpeedForHeight(heightMetres: number, gravity: number = CHARACTER_GRAVITY): number {
  if (!(heightMetres > 0) || !(gravity > 0)) return 0;
  return Math.sqrt(2 * gravity * heightMetres);
}

/** Apex height (m) reached with take-off speed `speed`. */
export function jumpHeightForSpeed(speed: number, gravity: number = CHARACTER_GRAVITY): number {
  if (!(speed > 0) || !(gravity > 0)) return 0;
  return (speed * speed) / (2 * gravity);
}
