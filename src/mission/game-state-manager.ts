/**
 * GameStateManager - the single-player screen flow: Loading / MainMenu / Playing / Paused /
 * MatchEnd. Created by FpsObjectiveGameMode; owns the screens and switches cameras' input,
 * pointer lock and the music bed with them. The transition rules at the end of this file are
 * pure, so tests run them without a world.
 *
 *   Loading ─▶ MainMenu ─▶ Playing ⇄ Paused
 *                 ▲            │       │
 *                 │            ▼       ▼
 *                 └──────── MatchEnd ◀─┘   (MatchEnd ─▶ Playing is Play Again)
 *
 * The pause menu and the result screen stop the world (`world.paused`), which holds game
 * ticks, physics, timers, tweens and behavior trees. The online deathmatch has its own
 * overlay that never pauses.
 */

import * as ENGINE from '@gnsx/genesys.js';

import { setEffectsVolume, setMusicVolume, setSfxWorld, startMusicBed, stopMusicBed } from '../audio/game-audio.js';
import type { WarmupProgressCallback } from '../enemies/enemy-asset-warmup.js';
import { getSavedEffectsVolume, getSavedMusicVolume, getSavedSensitivity } from '../game/game-settings.js';
import type { MatchSummary } from '../game/match-summary.js';
import { FpsPlayerController, PAUSE_KEY_DEBOUNCE_MS, type PauseKeyHandler } from '../player/fps-player-controller.js';
import type { FpsHud } from '../ui/hud/fps-hud.js';
import { LoadingHud } from '../ui/screens/loading-hud.js';
import { MainMenuHud } from '../ui/screens/main-menu-hud.js';
import { MatchEndHud } from '../ui/screens/match-end-hud.js';
import { PauseMenuHud } from '../ui/screens/pause-menu-hud.js';

/** What the mode does at each step of the flow. */
export interface GameFlowHooks {
  /** Loading screen: warm assets, reporting progress. */
  warmup(onProgress: WarmupProgressCallback): Promise<void>;
  /** Play or Play Again: reset the mission and spawn a fresh run. */
  startGame(): Promise<void>;
  /** Back to the main menu: tear the run down without spawning. */
  endMatch(): Promise<void>;
}

export class GameStateManager implements PauseKeyHandler {
  public currentState: GameState = 'Loading';
  /** Fires at the end of every transition, with the state entered. */
  public readonly onStateChanged = new ENGINE.Delegate<[GameState], void>();

  private loadingHud: LoadingHud | null = null;
  private mainMenu: MainMenuHud | null = null;
  private pauseMenu: PauseMenuHud | null = null;
  private matchEndHud: MatchEndHud | null = null;
  private hud: FpsHud | null = null;
  /** Serializes async transitions so Play Again / menu cannot overlap. */
  private isTransitioning: boolean = false;
  /** performance.now() when pause opened — suppresses same-Escape resume toggle. */
  private pauseOpenedAtMs: number = 0;
  /** True while this flow holds the world (pause menu, result screen). */
  private isWorldFrozen: boolean = false;
  /**
   * Browser Escape while pointer-locked often unlocks without delivering keydown.
   * Pause when lock is lost during Playing so one Escape opens the menu.
   */
  private readonly onPointerLockChange = (): void => {
    if (this.currentState !== 'Playing' || this.isTransitioning) return;
    if (this.world.inputManager.isPointerLocked()) return;
    this.pause();
  };

  constructor(private readonly world: ENGINE.World, private readonly hooks: GameFlowHooks) {
    setSfxWorld(world);
  }

  public async initialize(): Promise<void> {
    const container = this.world.gameContainer;
    const uiManager = this.world.uiManager;
    if (!container || !uiManager) return;

    this.loadingHud = new LoadingHud(uiManager);
    await this.loadingHud.initialize();
    this.mainMenu = new MainMenuHud(uiManager, this.world);
    await this.mainMenu.initialize();
    this.pauseMenu = new PauseMenuHud(uiManager, this.world);
    await this.pauseMenu.initialize();
    this.matchEndHud = new MatchEndHud(uiManager);
    await this.matchEndHud.initialize();

    this.applySavedSettings();
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
  }

  /** The gameplay HUD, once mounted. It may arrive after Playing began. */
  public setHud(hud: FpsHud): void {
    this.hud = hud;
    if (this.currentState === 'Playing') hud.show();
  }

  // ── Transitions ───────────────────────────────────────────────────────────────

  /**
   * Session boot: show loading UI, run asset warmup, then enter main menu.
   * Only used once at beginPlay — returning from a match skips this state.
   */
  public async goToLoading(): Promise<void> {
    await this.transition(async () => {
      this.enter('Loading');
      this.leavePlay();
      this.hud?.reset();
      this.loadingHud?.setProgress(0, 1, 'Preparing…');
      this.loadingHud?.show();
      // The music bed starts with the title and plays on through Play, pause and Retry.
      void startMusicBed(this.world);
      this.onStateChanged.invoke('Loading');

      try {
        await this.hooks.warmup((done, total, label) => this.loadingHud?.setProgress(done, total, label));
      } catch (err) {
        console.error('[GameStateManager] warmup failed:', err);
      }
      await this.enterMainMenu(false);
    });
  }

  /** Leave the run for the main menu. */
  public async goToMainMenu(): Promise<void> {
    if (!canEnterState(this.currentState, 'MainMenu')) return;
    await this.transition(() => this.enterMainMenu(true));
  }

  /** Play, or Play Again from the result screen: reset the run, then hand control over. */
  public async startGame(): Promise<void> {
    if (!canEnterState(this.currentState, 'Playing')) return;
    await this.transition(async () => {
      this.enter('Playing');
      this.hideScreens();
      // The controller may have spawned since, or Options changed in the menu.
      this.applySavedSettings();
      // Input comes back even if the spawn fails, so the player is never stuck.
      try {
        await this.hooks.startGame();
      } finally {
        this.setPlayerInputEnabled(true);
      }
      this.hud?.show();
      this.world.inputManager.requestPointerLock({ unadjustedMovement: true });
      this.onStateChanged.invoke('Playing');
    });
  }

  /** Escape / P: pause while playing, resume while paused. */
  public handlePauseKey(): void {
    // Same Escape may unlock (pointerlockchange→pause) then deliver keydown; that is not Resume.
    const action = pauseKeyAction(this.currentState, performance.now() - this.pauseOpenedAtMs);
    if (action === 'pause') this.pause();
    else if (action === 'resume') this.resume();
  }

  public pause(): void {
    if (!canEnterState(this.currentState, 'Paused') || this.isTransitioning) return;
    // Set state before unlocking so pointerlockchange does not re-enter pause.
    this.enter('Paused');
    this.pauseOpenedAtMs = performance.now();
    this.leavePlay();
    this.pauseMenu?.show(
      () => this.resume(),
      () => { void this.goToMainMenu(); },
    );
    this.onStateChanged.invoke('Paused');
  }

  public resume(): void {
    if (this.currentState !== 'Paused' || this.isTransitioning) return;
    this.enter('Playing');
    this.pauseMenu?.hide();
    // Options may have changed sensitivity while paused.
    this.applySavedSettings();
    this.setPlayerInputEnabled(true);
    this.hud?.show();
    this.world.inputManager.requestPointerLock({ unadjustedMovement: true });
    this.onStateChanged.invoke('Playing');
  }

  /** Show the result screen built by the active mode. */
  public showMatchEnd(summary: MatchSummary): void {
    if (!canEnterState(this.currentState, 'MatchEnd') || this.isTransitioning) return;
    this.enter('MatchEnd');
    this.leavePlay();
    this.matchEndHud?.show(
      summary,
      () => { void this.startGame(); },
      () => { void this.goToMainMenu(); },
    );
    this.onStateChanged.invoke('MatchEnd');
  }

  public destroy(): void {
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    // Leaving the mode while paused (level change) must not leave the next world held.
    if (this.isWorldFrozen) this.setWorldFrozen(false);
    stopMusicBed(this.world);
    this.loadingHud?.destroy();
    this.mainMenu?.destroy();
    this.pauseMenu?.destroy();
    this.matchEndHud?.destroy();
  }

  // ── Helpers ───────────────────────────────────────────────────────────────────

  private async enterMainMenu(runEndMatch: boolean): Promise<void> {
    // Leave play first so death / objective handlers ignore mid-teardown events.
    this.enter('MainMenu');
    this.leavePlay();
    if (runEndMatch) {
      try {
        await this.hooks.endMatch();
      } catch (err) {
        console.error('[GameStateManager] endMatch failed:', err);
      }
    }
    this.hud?.reset();
    this.mainMenu?.show(() => { void this.startGame(); });
    this.onStateChanged.invoke('MainMenu');
  }

  /** Run one async transition at a time. */
  private async transition(run: () => Promise<void>): Promise<void> {
    if (this.isTransitioning) return;
    this.isTransitioning = true;
    try {
      await run();
    } finally {
      this.isTransitioning = false;
    }
  }

  /** Set the state, and stop or start the world to match it. */
  private enter(state: GameState): void {
    this.currentState = state;
    this.setWorldFrozen(freezesWorld(state));
  }

  /** Take control from the player and clear the screen for the next one. */
  private leavePlay(): void {
    this.setPlayerInputEnabled(false);
    this.world.inputManager.exitPointerLock();
    this.hud?.hide();
    this.hideScreens();
  }

  private hideScreens(): void {
    this.loadingHud?.hide();
    this.mainMenu?.hide();
    this.pauseMenu?.hide();
    this.matchEndHud?.hide();
  }

  private setPlayerInputEnabled(enabled: boolean): void {
    const controller = this.world.getPlayerControllerAt(0);
    if (controller instanceof FpsPlayerController) controller.setInputEnabled(enabled);
  }

  /** Only a standalone game owns its game speed; this flow never runs online. */
  private setWorldFrozen(frozen: boolean): void {
    this.isWorldFrozen = frozen;
    if (ENGINE.NetRuntime.isStandalone() && this.world.paused !== frozen) this.world.paused = frozen;
  }

  private applySavedSettings(): void {
    const controller = this.world.getPlayerControllerAt(0);
    if (controller instanceof FpsPlayerController) {
      controller.applySavedMouseSensitivity();
    } else {
      // No controller yet: still seed the global look settings.
      ENGINE.DefaultPlayerController.inputSettings.lookSensitivity = getSavedSensitivity();
    }
    setMusicVolume(getSavedMusicVolume());
    setEffectsVolume(getSavedEffectsVolume());
  }
}

// ── Flow rules (pure, tested) ─────────────────────────────────────────────────────────────

export type GameState = 'Loading' | 'MainMenu' | 'Playing' | 'Paused' | 'MatchEnd';

const NEXT_STATES: Readonly<Record<GameState, readonly GameState[]>> = {
  Loading: ['MainMenu'],
  MainMenu: ['Playing'],
  Playing: ['Paused', 'MatchEnd'],
  Paused: ['Playing', 'MatchEnd', 'MainMenu'],
  MatchEnd: ['Playing', 'MainMenu'],
};

/** True when the flow may go from `from` to `to`. */
export function canEnterState(from: GameState, to: GameState): boolean {
  return NEXT_STATES[from].includes(to);
}

/**
 * True for the states that stop the world (game time, physics, timers, AI): the pause
 * menu and the result screen. Menus and loading keep it running.
 */
export function freezesWorld(state: GameState): boolean {
  return state === 'Paused' || state === 'MatchEnd';
}

export type PauseKeyAction = 'pause' | 'resume' | 'none';

/**
 * What Escape / P does in `state`. `msSincePauseOpened` stops the same Escape that
 * opened the pause menu (pointer unlock, then keydown) from closing it again.
 */
export function pauseKeyAction(
  state: GameState,
  msSincePauseOpened: number,
  debounceMs: number = PAUSE_KEY_DEBOUNCE_MS,
): PauseKeyAction {
  if (state === 'Playing') return 'pause';
  if (state === 'Paused') return msSincePauseOpened < debounceMs ? 'none' : 'resume';
  return 'none';
}
