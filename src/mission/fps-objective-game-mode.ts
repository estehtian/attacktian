/**
 * FpsObjectiveGameMode — single-player mission: defeat the enemies, reach the exit.
 *
 * Owns the solo flow (loading → main menu → playing ⇄ paused → result), the
 * enemy bots, the objective and the mission result screen (time, kills, deaths).
 * Shared player / HUD / respawn plumbing lives in FpsGameModeBase.
 *
 * The pieces under it are already network-ready for a co-op build on this scene:
 * enemies run on the server and spawn through the scene's EnemyNetSpawnerNode, target the
 * nearest living player, and replicate their weapon, pose and death; the exit trigger
 * replicates; the objective is published to FpsMissionSessionInfo. This mode's own
 * screen flow (menu, pause that stops the world, result screen) is single-player: a
 * co-op mode would follow FpsDeathmatchGameMode (server-run rules, client UI from the
 * replicated session) and keep the same EnemySpawner and ObjectiveTracker.
 */

import * as ENGINE from '@gnsx/genesys.js';

import { GameSfxUrls, playSfx } from '../audio/game-audio.js';
import { DEBUG, ENEMY } from '../const.js';
import { warmEnemyAssets } from '../enemies/enemy-asset-warmup.js';
import { EnemySpawnPointNode } from '../enemies/enemy-spawn-point-node.js';
import { EnemySpawner } from '../enemies/enemy-spawner.js';
import { FpsEnemyPawn } from '../enemies/fps-enemy-pawn.js';
import { FpsGameModeBase } from '../game/fps-game-mode-base.js';
import { buildMissionSummary } from '../game/match-summary.js';
import { suppressAllCollisionDebugVisuals } from '../game/suppress-trigger-debug-visual.js';
import { AmmoPickupNode } from '../pickups/ammo-pickup-node.js';
import { FpsHealthPickupNode } from '../pickups/fps-health-pickup-node.js';
import type { FpsPawn } from '../player/fps-pawn.js';
import type { FpsPlayerController } from '../player/fps-player-controller.js';
import { BTDebugHud } from '../ui/hud/bt-debug-hud.js';
import { GrenadeProjectileNode } from '../weapons/grenade-projectile-node.js';
import { ExitTriggerNode } from './exit-trigger-node.js';
import { FpsMissionSessionInfo } from './fps-mission-session-info.js';
import { GameStateManager } from './game-state-manager.js';
import { MatchClock } from './match-clock.js';
import { ObjectiveTracker } from './objective-tracker.js';

@ENGINE.GameClass()
export class FpsObjectiveGameMode extends FpsGameModeBase {

  /** Solo screen flow FSM. */
  public gameStateManager: GameStateManager | null = null;

  /** Mission objective tracker. */
  public readonly objectives = new ObjectiveTracker();

  private readonly enemySpawner = new EnemySpawner();
  /** Mission time; stops while paused and on the result screen. */
  private readonly clock = new MatchClock();
  private btDebugHud: BTDebugHud | null = null;
  private navCheckTimerId: number | null = null;

  // ── Rules hooks ────────────────────────────────────────────────────────────────

  protected override isMatchLive(): boolean {
    return this.gameStateManager?.currentState === 'Playing';
  }

  protected override onLocalPlayerReady(_pawn: FpsPawn, controller: FpsPlayerController): void {
    controller.setPauseHandler(this.gameStateManager);
  }

  // ── GameMode lifecycle ─────────────────────────────────────────────────────────

  public override initialize(options?: ENGINE.GameModeOptions): void {
    super.initialize({
      ...options,
      gameSessionInfoFactory: () => FpsMissionSessionInfo.create(),
    });

    this.listen(FpsEnemyPawn.onEnemyDeath, () => {
      if (!this.isMatchLive()) return;
      // Only the player fights the bots in this mode, so every enemy death is a player kill.
      this.recordKill(this.localController());
      this.objectives.handleEnemyDied();
    });
    this.listen(ExitTriggerNode.onPlayerReachedExit, () => {
      if (this.isMatchLive()) this.objectives.handlePlayerReachedExit();
    });
    this.listen(this.objectives.onLevelComplete, () => this.showMissionResult());
    this.listen(this.objectives.onGoalTextChanged, (text) => this.hud?.showGoalText(text));
    this.listen(FpsEnemyPawn.onEnemyFire, () => {
      playSfx(this.getWorld(), GameSfxUrls.enemyFire, ENEMY.fireSoundVolume);
    });
    this.listen(FpsEnemyPawn.onEnemyHitPlayer, () => {
      playSfx(this.getWorld(), GameSfxUrls.enemyHitPlayer, ENEMY.hitPlayerSoundVolume);
    });
  }

  public override beginPlay(): boolean {
    if (!super.beginPlay()) {
      return false;
    }
    // Single-player mode: nothing to run on a dedicated server.
    if (ENGINE.NetRuntime.isDedicatedServer()) return true;

    const world = this.getWorld();
    if (!world) return true;

    this.objectives.setExitTrigger(world.getNode(ExitTriggerNode));
    this.gameStateManager = new GameStateManager(world, {
      warmup: (onProgress) => warmEnemyAssets(this.enemyPrefabPaths(world), onProgress),
      startGame: () => this.resetObjective(),
      endMatch: () => this.endMatch(),
    });
    this.listen(this.gameStateManager.onStateChanged, (state) => {
      if (state === 'Playing') this.clock.start(performance.now());
      else this.clock.pause(performance.now());
    });
    void this.bootSession(world);

    // Game-time timer, cleared in endPlay: report a missing navmesh once the level has settled.
    this.navCheckTimerId = world.timerSystem.setTimeout(() => {
      this.navCheckTimerId = null;
      const navServer = this.getWorld()?.gameLoop?.navigationServer;
      if (!navServer?.isReady()) {
        console.warn('[FpsObjectiveGameMode] No ready navmesh: enemies walk in straight lines. Bake the navmesh component in the editor.');
      }
    }, 2);
    return true;
  }

  public override endPlay(): boolean {
    if (!super.endPlay()) {
      return false;
    }
    this.btDebugHud?.destroy();
    this.btDebugHud = null;

    this.objectives.setSessionInfo(null);
    if (this.navCheckTimerId !== null) {
      this.getWorld()?.timerSystem.clearTimer(this.navCheckTimerId);
      this.navCheckTimerId = null;
    }

    this.gameStateManager?.destroy();
    this.gameStateManager = null;
    return true;
  }

  // ── Session boot ───────────────────────────────────────────────────────────────

  /** Mount the HUD before the loading screen and menu, so the HUD cannot miss Playing. */
  private async bootSession(world: ENGINE.World): Promise<void> {
    const hud = await this.mountHud();
    if (hud) this.gameStateManager?.setHud(hud);

    if (DEBUG) {
      this.btDebugHud = new BTDebugHud(world);
      this.btDebugHud.initialize();
    }

    await this.gameStateManager?.initialize();
    void this.gameStateManager?.goToLoading();
  }

  private enemyPrefabPaths(world: ENGINE.World): string[] {
    return world
      .getNodes(EnemySpawnPointNode)
      .map((spawnPoint) => spawnPoint.getEnemyPrefabPath())
      .filter((path): path is string => !!path);
  }

  // ── Mission teardown / reset ───────────────────────────────────────────────────

  /**
   * Tear down an in-progress or finished mission: reset objectives/pickups/exit,
   * destroy spawned enemies, and return the local player to PlayerStart.
   * Does not spawn enemies — call resetObjective() for a fresh run.
   */
  public async endMatch(): Promise<void> {
    this.objectives.reset();

    const world = this.getWorld();
    if (!world) return;

    for (const node of [
      ...world.getNodes(AmmoPickupNode),
      ...world.getNodes(FpsHealthPickupNode),
      ...world.getNodes(ExitTriggerNode),
    ]) node.reset();
    this.enemySpawner.destroyAll(world);
    // A grenade still in flight would explode into the next run; removing one is silent.
    for (const grenade of world.getNodes(GrenadeProjectileNode)) grenade.destroy();

    const controller = this.localController();
    if (controller) {
      await this.respawnPlayer(controller);
    }
  }

  /** Reset the mission (objective, stats, clock) and spawn fresh enemies. */
  public async resetObjective(): Promise<void> {
    await this.endMatch();

    const world = this.getWorld();
    if (!world) return;

    this.clock.reset();
    this.resetPlayerScore(this.localController());
    this.objectives.setSessionInfo(world.getNode(FpsMissionSessionInfo) ?? null);

    const count = await this.enemySpawner.spawnAll(world);
    // Fresh enemy capsules/triggers may bring MeshBasic debug materials back.
    suppressAllCollisionDebugVisuals(world);
    this.objectives.setAliveEnemyCount(count);
  }

  private showMissionResult(): void {
    this.clock.pause(performance.now());
    const info = this.localController()?.getPlayerInfo();
    const summary = buildMissionSummary({
      elapsedMs: this.clock.elapsedMs(performance.now()),
      kills: info?.kills ?? 0,
      deaths: info?.deaths ?? 0,
    });
    this.gameStateManager?.showMatchEnd(summary);
  }
}
