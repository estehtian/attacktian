import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { GAME_CONFIG, UI_CONFIG } from './const.js';
import { AdvancedFPSEnemy } from './enemies.js';
import { ShotgunPickupNode, SMGPickupNode, SniperRiflePickupNode } from './pickups.js';
import { AdvancedFPSPlayerPawn } from './player.js';
import { EndGameUI } from './ui/endgame-ui.js';
import { GameHUD } from './ui/game-hud.js';
import { MenuUI } from './ui/menu-ui.js';

export enum GameState {
  Menu = 'menu',
  Playing = 'playing',
  EndOfMatch = 'end_of_match'
}

interface FPSGameModeOptions extends ENGINE.GameModeOptions {
  enemyCount?: number;
  enemyModelUrl?: string;
  enemyMaxHealth?: number;
  endMatchDelay?: number; // Delay in seconds before triggering EOM state
  uiContainer: HTMLElement;
}

@ENGINE.GameClass()
export class FPSGameMode extends ENGINE.GameMode<FPSGameModeOptions> {

  // Game state management
  private currentState: GameState = GameState.Menu;
  private gameStartTime: number = 0;
  private enemiesKilled: number = 0;
  private totalEnemies: number = 0;

  // Game nodes (stored to manage spawning/despawning)
  private playerPawn: AdvancedFPSPlayerPawn | null = null;
  private enemies: AdvancedFPSEnemy[] = [];
  private weaponPickups: ENGINE.SceneNode[] = [];

  // UI nodes
  private menuUI: MenuUI | null = null;
  private endGameUI: EndGameUI | null = null;
  private gameHUD: GameHUD | null = null;


  // HUD update timer
  private hudUpdateTimer: number | null = null;

  // End match delay timer
  private endMatchTimer: number | null = null;

  constructor() {
    super();
  }

  public override beginPlay(): boolean {
    if (!super.beginPlay()) {
      return false;
    }
    this.initializeUI();
    this.transitionToState(GameState.Menu);

    return true;
  }


  private async initializeUI(): Promise<void> {
    // Create menu UI
    this.menuUI = new MenuUI(this.options.uiContainer);

    this.menuUI.onStartGame.add(() => {
      this.startGame();
    });

    // Create end game UI
    this.endGameUI = new EndGameUI(this.options.uiContainer);

    this.endGameUI.onRestartGame.add(() => {
      this.restartGame();
    });

    // Create game HUD
    this.gameHUD = new GameHUD(this.options.uiContainer);
  }

  public transitionToState(newState: GameState): void {
    console.log(`Transitioning from ${this.currentState} to ${newState}`);

    // Exit current state
    this.exitState(this.currentState);

    // Enter new state
    this.currentState = newState;
    this.enterState(newState);

    this.menuUI?.setVisible(newState === GameState.Menu);
    this.endGameUI?.setVisible(newState === GameState.EndOfMatch);
    this.gameHUD?.setVisible(newState === GameState.Playing);
  }

  private exitState(state: GameState): void {
    switch (state) {
      case GameState.Playing:
        this.stopHUDUpdates();
        this.clearEndMatchTimer();
        this.despawnGameplayNodes();
        break;
    }
  }

  private enterState(state: GameState): void {
    switch (state) {
      case GameState.Menu:
        break;
      case GameState.Playing:
        this.spawnGameplayNodes();
        this.gameStartTime = Date.now();
        this.enemiesKilled = 0;
        this.updateHUD();
        this.startHUDUpdates();
        break;
      case GameState.EndOfMatch:
        const matchTime = (Date.now() - this.gameStartTime) / 1000;
        this.endGameUI?.showResults(matchTime, this.enemiesKilled);
        break;
    }
  }

  private startGame(): void {
    this.transitionToState(GameState.Playing);
  }

  private restartGame(): void {
    this.transitionToState(GameState.Playing);
  }

  // eslint-disable-next-line custom/require-super-call -- the demo spawns its own pawn class instead of the configured pawn factory
  public override getPawnFactory(): () => Promise<ENGINE.Pawn> {
    return async () => AdvancedFPSPlayerPawn.create();
  }

  // eslint-disable-next-line custom/require-super-call -- the demo spawns and possesses its own pawn instead of PlayerStart based spawning
  public override async restartPlayer(controller: ENGINE.PlayerController): Promise<void> {
    const world = this.getWorld();
    if (!world) return;

    // Only spawn when gameplay is active; the engine also calls this at startup
    // (before beginPlay transitions to Menu), so we guard here to avoid creating
    // the pawn — and its UI elements — before the player has started a match.
    if (this.currentState !== GameState.Playing) return;

    // Destroy the stale pawn so its HUD cleans up before the new one is created
    if (this.playerPawn) {
      this.playerPawn.destroy();
      this.playerPawn = null;
    }

    const position = ENGINE.MathHelpers.makeVector({ up: ENGINE.CHARACTER_HEIGHT / 2 });
    this.playerPawn = AdvancedFPSPlayerPawn.create({ position });
    world.add(this.playerPawn);
    controller.possess(this.playerPawn);
  }

  private spawnGameplayNodes(): void {
    const world = this.getWorld();
    if (!world) {
      console.error('Cannot spawn nodes: no world available');
      return;
    }

    // Spawn player via the GameMode infrastructure
    const controller = world.getNode(ENGINE.PlayerController);
    if (controller) {
      this.restartPlayer(controller);
    }

    // Spawn enemies
    this.spawnEnemies();

    // Spawn weapon pickups
    this.spawnWeaponPickups();
  }

  private spawnEnemies(): void {
    const world = this.getWorld();
    if (!world) return;

    const options = this.options as FPSGameModeOptions;
    this.totalEnemies = options.enemyCount ?? GAME_CONFIG.ENEMY_COUNT;
    this.enemies = [];

    // Spawn enemies in a circle around the player
    for (let i = 0; i < this.totalEnemies; i++) {
      const angle = (i / this.totalEnemies) * Math.PI * 2;
      const distance = 8 + Math.random() * 5; // 8-13 units from center
      const x = Math.cos(angle) * distance;
      const z = Math.sin(angle) * distance;

      const enemy = AdvancedFPSEnemy.create({
        position: new THREE.Vector3(x, 0, z),
        scale: new THREE.Vector3(1, 1, 1),
        modelUrl: options.enemyModelUrl ?? GAME_CONFIG.ENEMY_MODEL_URL,
        maxHealth: options.enemyMaxHealth ?? GAME_CONFIG.ENEMY_MAX_HEALTH
      });

      // Listen for enemy death - need to get the EnemyCharacterStatsNode specifically
      const statsNode = enemy.getNode(ENGINE.CharacterStatsNode);
      if (statsNode) {
        statsNode.onDeath.add(() => {
          this.onEnemyKilled();
        });
      }

      this.enemies.push(enemy);
    }

    world.add(...this.enemies);
  }

  private spawnWeaponPickups(): void {
    const world = this.getWorld();
    if (!world) return;

    // Create weapon pickups
    const smgPickup = SMGPickupNode.create({
      position: new THREE.Vector3(-5, 0.5, 0),
      scale: new THREE.Vector3(3, 3, 3)
    });

    const shotgunPickup = ShotgunPickupNode.create({
      position: new THREE.Vector3(5, 0.5, 0),
      scale: new THREE.Vector3(3, 3, 3)
    });

    const sniperPickup = SniperRiflePickupNode.create({
      position: new THREE.Vector3(0, 0.5, 5),
      scale: new THREE.Vector3(3, 3, 3)
    });

    this.weaponPickups = [smgPickup, shotgunPickup, sniperPickup];
    world.add(...this.weaponPickups);
  }

  private despawnGameplayNodes(): void {
    if (!this.getWorld()) return;

    // Destroy player pawn so its HUD and weapon nodes clean up (controller is managed by the engine)
    if (this.playerPawn) {
      this.playerPawn.destroy();
      this.playerPawn = null;
    }

    // Remove enemies
    for (const enemy of this.enemies) {
      enemy.destroy();
    }
    this.enemies = [];

    // Remove weapon pickups
    for (const pickup of this.weaponPickups) {
      pickup.destroy();
    }
    this.weaponPickups = [];
  }

  private onEnemyKilled(): void {
    this.enemiesKilled++;
    console.log(`Enemy killed! ${this.enemiesKilled}/${this.totalEnemies}`);

    // Update HUD
    this.updateHUD();

    // Check if all enemies are dead
    if (this.enemiesKilled >= this.totalEnemies) {
      this.scheduleEndMatch();
    }
  }

  private scheduleEndMatch(): void {
    const options = this.options as FPSGameModeOptions;
    const delaySeconds = options.endMatchDelay ?? GAME_CONFIG.END_MATCH_DELAY; // Default 2 seconds delay
    const delayMs = delaySeconds * 1000; // Convert to milliseconds for setTimeout

    console.log(`All enemies killed! End of match in ${delaySeconds} seconds...`);

    // Clear any existing end match timer
    if (this.endMatchTimer !== null) {
      clearTimeout(this.endMatchTimer);
    }

    // Schedule the end of match transition
    this.endMatchTimer = window.setTimeout(() => {
      this.endMatchTimer = null;
      this.transitionToState(GameState.EndOfMatch);
    }, delayMs);
  }

  public getCurrentState(): GameState {
    return this.currentState;
  }

  public getMatchTime(): number {
    if (this.currentState !== GameState.Playing) {
      return 0;
    }
    return (Date.now() - this.gameStartTime) / 1000;
  }

  public getEnemiesKilled(): number {
    return this.enemiesKilled;
  }

  public getTotalEnemies(): number {
    return this.totalEnemies;
  }

  private updateHUD(): void {
    if (!this.gameHUD || this.currentState !== GameState.Playing) return;

    const currentTime = this.getMatchTime();
    this.gameHUD.updateGameTime(currentTime);
    this.gameHUD.updateKillCount(this.enemiesKilled, this.totalEnemies);
  }

  private startHUDUpdates(): void {
    if (this.hudUpdateTimer !== null) return;

    this.hudUpdateTimer = window.setInterval(() => {
      this.updateHUD();
    }, UI_CONFIG.HEALTH_UPDATE_INTERVAL); // Update every 100ms for smooth time display
  }

  private stopHUDUpdates(): void {
    if (this.hudUpdateTimer !== null) {
      clearInterval(this.hudUpdateTimer);
      this.hudUpdateTimer = null;
    }
  }

  private clearEndMatchTimer(): void {
    if (this.endMatchTimer !== null) {
      clearTimeout(this.endMatchTimer);
      this.endMatchTimer = null;
    }
  }

  // Cleanup when game mode is destroyed
  public override endPlay(): boolean {
    if (!super.endPlay()) {
      return false;
    }
    // Stop HUD updates
    this.stopHUDUpdates();

    // Clear any pending end match timer
    this.clearEndMatchTimer();

    // Clean up UI nodes
    this.menuUI?.destroy();
    this.endGameUI?.destroy();
    this.gameHUD?.destroy();


    return true;
  }
}
