/**
 * FpsGameModeBase — what every FPS mode shares, whatever its rules.
 *
 * Owns: the player pawn / controller factories, the gameplay HUD (health, ammo,
 * crosshair) for the local player, kill / death counts on PlayerInfo, and the
 * respawn helper.
 *
 * Subclasses own the rules: when a match is live, what a death means, how a
 * match ends and which screens frame it. See FpsObjectiveGameMode.
 *
 * Online, deaths, kills and respawns are decided only on the server (in single
 * player the one machine is the server). Every machine binds the HUD to its own
 * local player's pawn. A dedicated server first opens the scene matchmaking
 * formed the match for (online-match.ts).
 */

import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { FpsPlayerController } from '../player/fps-player-controller.js';
import { sceneForMatch } from './online-match.js';
import { FpsPawn } from '../player/fps-pawn.js';
import { suppressAllCollisionDebugVisuals } from './suppress-trigger-debug-visual.js';
import { FpsHud } from '../ui/hud/fps-hud.js';

export abstract class FpsGameModeBase extends ENGINE.GameMode {

  /** Gameplay HUD, mounted by {@link mountHud}. */
  protected hud: FpsHud | null = null;

  /** True when this server is switching to another scene; subclasses skip their setup. */
  protected isLeavingLevel: boolean = false;

  /** Server: player pawns whose death this mode handles. */
  private readonly deathBoundPawns = new Set<FpsPawn>();
  /** The pawn the HUD currently shows. */
  private hudPawn: FpsPawn | null = null;
  /** Removes every handler added with {@link listen}; run in endPlay. */
  private readonly unsubscribers: (() => void)[] = [];

  // ── Rules hooks (subclasses) ───────────────────────────────────────────────────

  /** True while deaths count and players respawn (not during menus or results). */
  protected abstract isMatchLive(): boolean;

  /**
   * Called once the local player's pawn is ready and bound to the HUD.
   * Override to hand the controller mode-specific references.
   */
  protected onLocalPlayerReady(_pawn: FpsPawn, _controller: FpsPlayerController): void {}

  /**
   * Server: a player pawn died. `killer` is the player whose shot or grenade did it,
   * or null (an enemy bot, a fall, their own grenade).
   * Default: count the kill and death, then respawn while the match is live.
   */
  protected onPlayerKilled(
    victim: ENGINE.PlayerController,
    killer: ENGINE.PlayerController | null,
  ): void {
    if (!this.isMatchLive()) return;
    this.recordDeath(victim);
    if (killer) this.recordKill(killer);
    void this.respawnPlayer(victim);
  }

  // ── GameMode lifecycle ─────────────────────────────────────────────────────────

  public override initialize(options?: ENGINE.GameModeOptions): void {
    super.initialize({
      ...options,
      pawnFactory: async () => FpsPawn.create({ name: 'PlayerPawn' }),
      playerControllerFactory: async () =>
        FpsPlayerController.create({ name: 'PlayerController' }),
    });

    this.listen(FpsPawn.onPlayerPawnReady, (pawn) => {
      this.bindPlayerDeath(pawn);
      this.tryBindLocalPlayer(pawn);
    });
  }

  /** Subscribe `handler` until this mode ends: endPlay removes it. */
  protected listen<D extends ENGINE.Delegate<any[], void>>(delegate: D, handler: Parameters<D['add']>[0]): void {
    delegate.add(handler);
    this.unsubscribers.push(() => delegate.remove(handler));
  }

  public override beginPlay(): boolean {
    if (!super.beginPlay()) {
      return false;
    }

    if (ENGINE.NetRuntime.isDedicatedServer() && this.openMatchScene()) {
      this.isLeavingLevel = true;
      return true;
    }

    const world = this.getWorld();
    if (world) {
      // Online, a client's pawn can arrive or be possessed after its beginPlay.
      this.listen(world.onPlayerPawnChanged, (_controller, pawn) => {
        if (pawn instanceof FpsPawn) this.tryBindLocalPlayer(pawn);
      });

      // PIE keeps isEditorWorld — CollisionShape MeshBasic + ArrowHelper cones
      // break WebGPU postprocess MRT (empty WGSL OutputType). Suppress once here
      // and again after the rest of World.beginPlay finishes (root order varies).
      suppressAllCollisionDebugVisuals(world);
      queueMicrotask(() => {
        const w = this.getWorld();
        if (w?.isPlaying()) {
          suppressAllCollisionDebugVisuals(w);
        }
      });
    }
    return true;
  }

  public override endPlay(): boolean {
    if (!super.endPlay()) {
      return false;
    }
    for (const unsubscribe of this.unsubscribers.splice(0)) unsubscribe();
    this.deathBoundPawns.clear();

    this.hudPawn = null;
    this.hud?.destroy();
    this.hud = null;
    return true;
  }

  /**
   * Dedicated server: open the scene for the map + match type matchmaking sent
   * (getMatchKey). True when a level change started.
   */
  private openMatchScene(): boolean {
    const target = sceneForMatch(this.getMatchKey());
    const loop = this.getWorld()?.gameLoop;
    if (!target || !loop) return false;

    const current = loop.activeScenePath?.asStringPath ?? '';
    if (ENGINE.AssetPath.fromString(target).asStringPath === current) return false;

    console.log(`[FpsGameModeBase] Match ${JSON.stringify(this.getMatchKey())} → opening ${target}`);
    void loop.openLevel(target);
    return true;
  }

  // ── HUD (local player) ─────────────────────────────────────────────────────────

  /** Mount the gameplay HUD (hidden until the mode shows it). */
  protected async mountHud(): Promise<FpsHud | null> {
    const world = this.getWorld();
    const container = world?.gameContainer;
    const uiManager = world?.uiManager;
    if (!world || !container || !uiManager) return null;

    const hud = new FpsHud(uiManager, container);
    await hud.initialize();
    // The mode ended while the HUD loaded (left the match, level change): drop it.
    if (!this.isPlaying()) {
      hud.destroy();
      return null;
    }
    this.hud = hud;

    // Fast path if the player pawn already finished beginPlay before HUD mount.
    const existing = this.localController()?.getPawn();
    if (existing instanceof FpsPawn) {
      this.hudPawn = null;
      this.tryBindLocalPlayer(existing);
    }
    return this.hud;
  }

  /** Bind the HUD when `pawn` is this machine's own player's pawn. */
  private tryBindLocalPlayer(pawn: FpsPawn): void {
    const controller = this.localController();
    if (!controller || controller.getPawn() !== pawn) return;
    if (this.hudPawn === pawn && this.hud) return;

    pawn.ensureLocalView();
    if (this.hud) {
      this.hud.bindPawn(pawn);
      this.hudPawn = pawn;
    }
    this.onLocalPlayerReady(pawn, controller);
  }

  /** This machine's player controller, or null (a dedicated server has none). */
  protected localController(): FpsPlayerController | null {
    const world = this.getWorld();
    if (!world || ENGINE.NetRuntime.isDedicatedServer()) return null;
    if (ENGINE.NetRuntime.isStandalone()) {
      const controller = world.getPlayerControllerAt(0);
      return controller instanceof FpsPlayerController ? controller : null;
    }
    // Online, other players' controllers can replicate here too: pick the one this client owns.
    return world.getNodes(FpsPlayerController).find((c) => c.isOwnedByLocalClient()) ?? null;
  }

  // ── Deaths (server) ────────────────────────────────────────────────────────────

  /** The GameMode owns respawn policy — the pawn only fires onPlayerDeath. */
  private bindPlayerDeath(pawn: FpsPawn): void {
    if (!ENGINE.NetRuntime.isServer() || this.deathBoundPawns.has(pawn)) return;
    this.deathBoundPawns.add(pawn);
    this.listen(pawn.onPlayerDeath, (event) => {
      const victim = pawn.getController();
      if (!(victim instanceof ENGINE.PlayerController)) return;
      const killer = FpsGameModeBase.killerOf(event);
      this.onPlayerKilled(victim, killer === victim ? null : killer);
    });
  }

  /** The player controller behind a lethal hit (shooter or grenade owner), if any. */
  private static killerOf(event: ENGINE.DamageEvent): ENGINE.PlayerController | null {
    const root = event.instigator?.getRoot() ?? event.instigator ?? null;
    if (!(root instanceof ENGINE.Pawn)) return null;
    const controller = root.getController();
    return controller instanceof ENGINE.PlayerController ? controller : null;
  }

  // ── Kills / deaths (PlayerInfo, so a scoreboard reads the same data in any mode) ──

  protected recordKill(controller: ENGINE.PlayerController | null): void {
    const info = controller?.getPlayerInfo();
    if (info) info.kills += 1;
  }

  protected recordDeath(controller: ENGINE.PlayerController | null): void {
    const info = controller?.getPlayerInfo();
    if (info) info.deaths += 1;
  }

  protected resetPlayerScore(controller: ENGINE.PlayerController | null): void {
    const info = controller?.getPlayerInfo();
    if (!info) return;
    info.kills = 0;
    info.deaths = 0;
    info.score = 0;
  }

  // ── Respawn (server) ───────────────────────────────────────────────────────────

  /** Put the player back at a PlayerStart with full health and ammo. */
  public async respawnPlayer(controller: ENGINE.PlayerController): Promise<void> {
    const pawn = controller.getPawn();
    if (!(pawn instanceof FpsPawn)) return;

    const playerStart = this.findPlayerStart(controller);
    const position = playerStart?.getWorldPosition() ?? new THREE.Vector3();
    const rotation = playerStart?.getWorldRotation() ?? pawn.rotation.clone();
    pawn.respawnAt(position, rotation);
  }
}
