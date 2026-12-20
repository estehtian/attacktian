/**
 * FpsDeathmatchGameMode — online free-for-all: first to the kill limit, or the
 * most kills when time runs out, wins. Then results, then the next match on the
 * same server.
 *
 * Session: bounded match — start at DEATHMATCH_SETTINGS.minPlayers after a short
 * countdown; late joiners spawn straight in; below the minimum the match goes
 * back to waiting; after results the next match counts down.
 *
 * Server: runs the rules (deathmatch-rules.ts) every tick and writes the
 * result to FpsSessionInfo; kills and deaths go on each player's PlayerInfo.
 * Every client: shows the banner, the Tab scoreboard and the results from that
 * replicated state, and an Escape menu (Resume / Options / Leave Match) that does
 * not stop the match. If the server stops answering, a Connection lost screen offers
 * the way back to the menu (game/online-match.ts). Shared player / HUD /
 * respawn plumbing lives in FpsGameModeBase.
 */

import * as ENGINE from '@gnsx/genesys.js';

import { PAUSE_KEY_DEBOUNCE_MS, type FpsPlayerController, type PauseKeyHandler } from '../player/fps-player-controller.js';
import {
  INITIAL_MATCH_STATE,
  matchBannerText,
  pickWinner,
  rankPlayers,
  stepMatch,
  type MatchEvent,
  type MatchSettings,
  type MatchState,
} from './deathmatch-rules.js';
import { setEffectsVolume, setMusicVolume, setSfxWorld } from '../audio/game-audio.js';
import { isConnectionLost, watchConnection, type ConnectionWatch } from '../game/online-match.js';
import { getSavedEffectsVolume, getSavedMusicVolume } from '../game/game-settings.js';
import { leaveOnlineMatch } from '../game/online-match.js';
import type { FpsPawn } from '../player/fps-pawn.js';
import { ConnectionLostHud } from '../ui/screens/connection-lost-hud.js';
import { PauseMenuHud } from '../ui/screens/pause-menu-hud.js';
import { ScoreboardPanel, type ScoreboardRow } from '../ui/screens/scoreboard-panel.js';
import { DEATHMATCH_SETTINGS, DEATHMATCH_SOLO_TEST_MIN_PLAYERS } from '../const.js';
import { FpsGameModeBase } from '../game/fps-game-mode-base.js';
import { FpsSessionInfo } from './fps-session-info.js';

/** How often the client UI rereads the replicated match state, ms. */
const UI_REFRESH_MS = 250;

@ENGINE.GameClass()
export class FpsDeathmatchGameMode extends FpsGameModeBase implements PauseKeyHandler {

  /** Server: the rules' state, published to FpsSessionInfo each tick. */
  private match: MatchState = { ...INITIAL_MATCH_STATE };

  // Client UI
  private scoreboard: ScoreboardPanel | null = null;
  private uiTimer: ReturnType<typeof setInterval> | null = null;
  private isScoreboardHeld: boolean = false;
  private scoreboardController: FpsPlayerController | null = null;
  private pauseMenu: PauseMenuHud | null = null;
  private pauseOpenedAtMs: number = 0;
  private isLeaving: boolean = false;
  private connectionLostHud: ConnectionLostHud | null = null;
  private connectionWatch: ConnectionWatch | null = null;
  /**
   * Browser Escape while pointer-locked often unlocks without a keydown: open the menu then.
   * The chat composer (Enter) also releases the lock while the player types: not a pause.
   */
  private readonly onPointerLockChange = (): void => {
    const world = this.getWorld();
    const input = world?.inputManager;
    if (!world || !input || input.isPointerLocked() || this.isPauseOpen() || this.isBlockedByOverlay()) return;
    if (world.chatSystem.isComposerOpen()) return;
    this.openPause();
  };
  private readonly onScoreboardKey = (held: boolean): void => {
    this.isScoreboardHeld = held;
    this.refreshUI();
  };
  private readonly onGameClick = (): void => {
    if (this.isPauseOpen() || this.isBlockedByOverlay()) return;
    const input = this.getWorld()?.inputManager;
    if (input && !input.isPointerLocked()) {
      input.requestPointerLock({ unadjustedMovement: true });
    }
  };

  // ── Rules hooks ────────────────────────────────────────────────────────────────

  protected override isMatchLive(): boolean {
    return this.match.phase === 'playing';
  }

  /** Deaths only count during play, but players always come back. */
  protected override onPlayerKilled(
    victim: ENGINE.PlayerController,
    killer: ENGINE.PlayerController | null,
  ): void {
    if (this.isMatchLive()) {
      this.recordDeath(victim);
      if (killer) this.recordKill(killer);
    }
    void this.respawnPlayer(victim);
  }

  protected override onLocalPlayerReady(_pawn: FpsPawn, controller: FpsPlayerController): void {
    controller.setPauseHandler(this);
    if (this.scoreboardController === controller) return;
    this.scoreboardController?.onScoreboardKey.remove(this.onScoreboardKey);
    controller.onScoreboardKey.add(this.onScoreboardKey);
    this.scoreboardController = controller;
  }

  // ── GameMode lifecycle ─────────────────────────────────────────────────────────

  public override initialize(options?: ENGINE.GameModeOptions): void {
    super.initialize({
      ...options,
      gameSessionInfoFactory: () => FpsSessionInfo.create(),
    });
    // Built-in session text chat (Enter to type). Names and messages render as text.
    this.chatEnabled = true;
  }

  public override beginPlay(): boolean {
    if (!super.beginPlay()) {
      return false;
    }
    if (this.isLeavingLevel) return true;

    if (ENGINE.NetRuntime.isDedicatedServer()) {
      // Late joiners are welcome in a deathmatch: keep matchmaking backfill open.
      this.setAcceptingNewPlayers(true);
    }
    if (!ENGINE.NetRuntime.isHeadless()) {
      void this.mountClientUI();
    }
    return true;
  }

  public override tickPrePhysics(deltaTime: number): void {
    super.tickPrePhysics(deltaTime);
    if (ENGINE.NetRuntime.isServer() && !this.isLeavingLevel) {
      this.tickMatch(deltaTime);
    }
  }

  public override endPlay(): boolean {
    if (!super.endPlay()) {
      return false;
    }
    if (this.uiTimer !== null) {
      clearInterval(this.uiTimer);
      this.uiTimer = null;
    }
    this.scoreboardController?.onScoreboardKey.remove(this.onScoreboardKey);
    this.scoreboardController = null;
    this.getWorld()?.gameContainer?.removeEventListener('click', this.onGameClick);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    this.scoreboard?.destroy();
    this.scoreboard = null;
    this.pauseMenu?.destroy();
    this.pauseMenu = null;
    this.connectionLostHud?.destroy();
    this.connectionLostHud = null;
    this.connectionWatch = null;
    return true;
  }

  // ── Online pause (an overlay: the match keeps running) ─────────────────────────

  public handlePauseKey(): void {
    if (this.isBlockedByOverlay()) return;
    if (!this.isPauseOpen()) {
      this.openPause();
      return;
    }
    if (performance.now() - this.pauseOpenedAtMs < PAUSE_KEY_DEBOUNCE_MS) return;
    this.closePause();
  }

  private isPauseOpen(): boolean {
    return this.pauseMenu?.isVisible() ?? false;
  }

  /** Leaving, or the connection-lost screen is up: no pause menu, no pointer lock. */
  private isBlockedByOverlay(): boolean {
    return this.isLeaving || (this.connectionLostHud?.isVisible() ?? false);
  }

  private openPause(): void {
    if (!this.pauseMenu || this.isPauseOpen()) return;
    this.pauseOpenedAtMs = performance.now();
    this.localController()?.setInputEnabled(false);
    this.setChatBlocked(true);
    this.getWorld()?.inputManager.exitPointerLock();
    this.pauseMenu.show(
      () => this.closePause(),
      () => this.leaveMatch(),
    );
  }

  private closePause(): void {
    this.pauseMenu?.hide();
    this.localController()?.setInputEnabled(true);
    this.setChatBlocked(false);
    this.getWorld()?.inputManager.requestPointerLock({ unadjustedMovement: true });
  }

  /** No chat composer while a menu or the connection-lost screen is up (Enter does nothing there). */
  private setChatBlocked(blocked: boolean): void {
    this.getWorld()?.chatSystem.setComposerBlocked(blocked);
  }

  private leaveMatch(): void {
    const world = this.getWorld();
    if (this.isLeaving || !world) return;
    this.isLeaving = true;
    this.pauseMenu?.hide();
    this.connectionLostHud?.hide();
    void leaveOnlineMatch(world).then((left) => {
      if (left || !this.isPlaying()) return;
      // Still here: give control back. The pause menu offers Leave Match again, and the
      // next UI refresh brings back Connection lost if the server is still silent.
      this.isLeaving = false;
      this.openPause();
    });
  }

  // ── Client: connection lost ─────────────────────────────────────────────────────

  /**
   * Online client: when the server has sent nothing for a while, show the
   * connection-lost screen (Back to Menu); hide it again if messages resume.
   */
  private checkConnection(): void {
    if (!ENGINE.NetRuntime.isClient() || this.isLeaving || !this.connectionLostHud) return;
    const stats = this.getWorld()?.netWorld.getGameSession()?.getConnectionStats();
    if (!stats) return;

    const nowSec = performance.now() / 1000;
    this.connectionWatch = watchConnection(this.connectionWatch, stats.messagesReceived, nowSec);
    const lost = isConnectionLost(this.connectionWatch, nowSec);
    const shown = this.connectionLostHud.isVisible();
    if (lost && !shown) {
      this.pauseMenu?.hide();
      this.localController()?.setInputEnabled(false);
      this.setChatBlocked(true);
      this.getWorld()?.inputManager.exitPointerLock();
      this.connectionLostHud.show(() => this.leaveMatch());
    } else if (!lost && shown) {
      this.connectionLostHud.hide();
      this.localController()?.setInputEnabled(true);
      this.setChatBlocked(false);
    }
  }

  // ── Server: match rules ────────────────────────────────────────────────────────

  private settings(): MatchSettings {
    // Editor Play of this scene without clients is standalone: let one player test it.
    return ENGINE.NetRuntime.isStandalone()
      ? { ...DEATHMATCH_SETTINGS, minPlayers: DEATHMATCH_SOLO_TEST_MIN_PLAYERS }
      : DEATHMATCH_SETTINGS;
  }

  private tickMatch(deltaTime: number): void {
    const session = this.session();
    if (!session) return;

    const settings = this.settings();
    const players = this.playerInfos();
    const topKills = players.reduce((max, p) => Math.max(max, p.kills), 0);
    const step = stepMatch(this.match, { dtSec: deltaTime, playerCount: players.length, topKills }, settings);
    this.match = step.state;
    if (step.event) this.handleMatchEvent(step.event, session);

    session.matchPhase = this.match.phase;
    session.phaseTimeLeft = this.match.timeLeftSec;
    session.killLimit = settings.killLimit;
    session.minPlayers = settings.minPlayers;
  }

  private handleMatchEvent(event: MatchEvent, session: FpsSessionInfo): void {
    switch (event) {
      case 'matchStarted':
        session.winnerName = '';
        this.startFreshRound();
        break;
      case 'matchEnded': {
        const winner = pickWinner(this.playerInfos().map((p) => ({
          name: p.playerName,
          kills: p.kills,
          deaths: p.deaths,
        })));
        session.winnerName = winner?.name ?? '';
        break;
      }
      default:
        session.winnerName = '';
    }
  }

  /** Zero every score and put every player at a fresh spawn point. */
  private startFreshRound(): void {
    const world = this.getWorld();
    if (!world) return;
    for (const controller of world.getNodes(ENGINE.PlayerController)) {
      this.resetPlayerScore(controller);
      void this.respawnPlayer(controller);
    }
  }

  // ── Client: banner, scoreboard, results ────────────────────────────────────────

  private async mountClientUI(): Promise<void> {
    const hud = await this.mountHud();
    hud?.show();

    const world = this.getWorld();
    const container = world?.gameContainer;
    if (!world || !container || !this.isPlaying()) return;

    // The player's Options volumes apply online too (the pause menu has the same sliders).
    setSfxWorld(world);
    setMusicVolume(getSavedMusicVolume());
    setEffectsVolume(getSavedEffectsVolume());

    const pauseMenu = new PauseMenuHud(world.uiManager, world, 'Leave Match');
    await pauseMenu.initialize();
    // endPlay ran while the menu loaded: it found nothing to clean up, so bind nothing.
    if (!this.isPlaying()) {
      pauseMenu.destroy();
      return;
    }
    this.pauseMenu = pauseMenu;

    const connectionLost = new ConnectionLostHud(world.uiManager);
    await connectionLost.initialize();
    if (!this.isPlaying()) {
      connectionLost.destroy();
      return;
    }
    this.connectionLostHud = connectionLost;

    this.scoreboard = new ScoreboardPanel(container);
    container.addEventListener('click', this.onGameClick);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    this.onGameClick();

    this.uiTimer = setInterval(() => this.refreshUI(), UI_REFRESH_MS);
    this.refreshUI();
  }

  private refreshUI(): void {
    this.checkConnection();
    const session = this.session();
    if (!session || !this.scoreboard) return;

    const players = this.playerInfos();
    this.hud?.showGoalText(matchBannerText({
      phase: session.phase,
      timeLeftSec: session.phaseTimeLeft,
      playerCount: players.length,
      minPlayers: session.minPlayers,
      killLimit: session.killLimit,
    }));

    const localInfo = this.localController()?.getPlayerInfo() ?? null;
    const rows: ScoreboardRow[] = rankPlayers(players.map((p) => ({
      name: p.playerName,
      kills: p.kills,
      deaths: p.deaths,
      isLocal: p === localInfo,
    })));

    if (session.phase === 'results') {
      this.scoreboard.show({
        title: session.winnerName ? `${session.winnerName} wins!` : 'Match over',
        subtitle: `Next match in ${Math.ceil(session.phaseTimeLeft)}`,
        rows,
      });
    } else if (this.isScoreboardHeld) {
      this.scoreboard.show({ title: 'Scoreboard', subtitle: '', rows });
    } else {
      this.scoreboard.hide();
    }
  }

  // ── Helpers ────────────────────────────────────────────────────────────────────

  private session(): FpsSessionInfo | null {
    return this.getWorld()?.getNode(FpsSessionInfo) ?? null;
  }

  private playerInfos(): ENGINE.PlayerInfo[] {
    return this.getWorld()?.getNodes(ENGINE.PlayerInfo) ?? [];
  }
}
