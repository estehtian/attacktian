/**
 * FpsPlayerController - FPS-specific input layered on DefaultPlayerController.
 *
 * The base handles WASD, look, jump, fire, reload, interact and gamepad. This class adds
 * weapon slots, sprint, crouch, ADS, pause, the scoreboard key and a gate for menus. The
 * stance lives on the pawn, which replicates it; the controller only forwards keys.
 */

import * as ENGINE from '@gnsx/genesys.js';

import { LOADOUT } from '../weapons/weapon-loadout.js';
import { DEBUG } from '../const.js';
import { DEFAULT_MOUSE_SENSITIVITY, getSavedSensitivity } from '../game/game-settings.js';
import { FpsPawn } from './fps-pawn.js';

/** Escape that unlocked the pointer may also arrive as a keydown; ignore it this long, ms. */
export const PAUSE_KEY_DEBOUNCE_MS = 250;

/** Whatever owns pause for the active mode: the solo screen FSM or the online pause overlay. */
export interface PauseKeyHandler {
  /** Escape / P pressed. */
  handlePauseKey(): void;
}

@ENGINE.GameClass()
export class FpsPlayerController extends ENGINE.DefaultPlayerController {

  @ENGINE.property({ type: 'number', category: 'Input' })
  public mouseSensitivity: number = DEFAULT_MOUSE_SENSITIVITY;

  /** Tab pressed (true) / released (false). The active mode decides what it shows. */
  public readonly onScoreboardKey = new ENGINE.Delegate<[boolean], void>();

  private inputEnabled: boolean = true;
  private pauseHandler: PauseKeyHandler | null = null;

  public override getPawn(): FpsPawn | null {
    const pawn = super.getPawn();
    return pawn instanceof FpsPawn ? pawn : null;
  }

  /** Set by the active GameMode: who opens and closes pause for Escape / P. */
  public setPauseHandler(handler: PauseKeyHandler | null): void {
    this.pauseHandler = handler;
  }

  /** Sync inspector / options sensitivity with DefaultPlayerController look settings. */
  public applyMouseSensitivity(): void {
    ENGINE.DefaultPlayerController.inputSettings.lookSensitivity = this.mouseSensitivity;
  }

  /** Load saved sensitivity from localStorage and apply to look settings. */
  public applySavedMouseSensitivity(): void {
    this.mouseSensitivity = getSavedSensitivity();
    this.applyMouseSensitivity();
  }

  /**
   * Turn gameplay input on or off (menus, pause, match end). Turning it off lets go of every
   * held key and button, so the pawn stops moving, firing, sprinting and aiming. Escape, Tab
   * and the debug keys still work while it is off.
   */
  public setInputEnabled(enabled: boolean): void {
    if (!enabled && this.inputEnabled) {
      // The engine sends a release for everything held; then input flows again to this
      // controller, whose own gate below keeps gameplay keys out.
      const input = this.getWorld()?.inputManager;
      input?.setInputEnabled(false);
      input?.setInputEnabled(true);
    }
    this.inputEnabled = enabled;
  }

  public override beginPlay(): boolean {
    if (!super.beginPlay()) return false;
    this.applySavedMouseSensitivity();
    return true;
  }

  public override handleKeyDown(e: KeyboardEvent): boolean {
    const key = e.key;

    if (key === 'Escape' || key === 'p' || key === 'P') {
      this.handlePauseKey();
      return true;
    }

    // Debug god mode: single player only (online it would be a cheat).
    if (DEBUG && key === 'F5' && ENGINE.NetRuntime.isStandalone()) {
      e.preventDefault();
      const stats = this.getPawn()?.stats;
      stats?.setGodMode(!stats.isGodMode());
      return true;
    }

    if (key === 'Tab') {
      e.preventDefault();
      if (!e.repeat) this.onScoreboardKey.invoke(true);
      return true;
    }

    if (!this.inputEnabled) return false;

    const pawn = this.getPawn();
    const slot = Number.parseInt(key, 10) - 1;
    if (slot >= 0 && slot < LOADOUT.length) {
      pawn?.equipWeaponSlot(slot);
      return true;
    }
    if (key === 'Shift') {
      pawn?.setSprinting(true);
      return true;
    }
    if (key === 'Control') {
      if (pawn && !e.repeat) pawn.setCrouching(!pawn.isCrouching());
      return true;
    }
    return super.handleKeyDown(e);
  }

  public override handleKeyUp(e: KeyboardEvent): boolean {
    if (e.key === 'Tab') {
      this.onScoreboardKey.invoke(false);
      return true;
    }
    if (e.key === 'Shift') {
      this.getPawn()?.setSprinting(false);
      return true;
    }
    return super.handleKeyUp(e);
  }

  public override handleMouseWheel(e: WheelEvent): boolean {
    if (!this.inputEnabled) return false;
    const pawn = this.getPawn();
    if (!pawn?.loadout) return super.handleMouseWheel(e);
    const count = pawn.loadout.weapons.length;
    const step = e.deltaY > 0 ? 1 : -1;
    pawn.equipWeaponSlot((pawn.loadout.activeIndex + step + count) % count);
    return true;
  }

  public override handleMouseDown(button: ENGINE.MouseButton, e: MouseEvent): boolean {
    if (!this.inputEnabled) return false;
    if (button === ENGINE.MouseButton.Right) {
      this.getPawn()?.setADS(true);
      return true;
    }
    return super.handleMouseDown(button, e);
  }

  public override handleMouseUp(button: ENGINE.MouseButton, e: MouseEvent): boolean {
    if (button === ENGINE.MouseButton.Right) {
      this.getPawn()?.setADS(false);
      return true;
    }
    return super.handleMouseUp(button, e);
  }

  public override handleMouseMove(e: MouseEvent): boolean {
    if (!this.inputEnabled) return false;
    return super.handleMouseMove(e);
  }

  /** While input is off, a stick reads as centred, so a held stick cannot move the pawn. */
  public override handleGamepadAxisChange(gamepadIndex: number, axisIndex: number, value: number): boolean {
    return super.handleGamepadAxisChange(gamepadIndex, axisIndex, this.inputEnabled ? value : 0);
  }

  private handlePauseKey(): void {
    if (this.pauseHandler) {
      this.pauseHandler.handlePauseKey();
      return;
    }
    this.getWorld()?.inputManager.exitPointerLock();
  }
}
