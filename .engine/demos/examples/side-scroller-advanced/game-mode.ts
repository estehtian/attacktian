import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { GAME_CONFIG, LEVEL_CONFIG } from './const.js';
import { AdvancedLevelGenerator } from './level-generator.js';
import { AdvancedSideScrollerPlayer } from './player.js';
import { EndGameUI } from './ui/endgame-ui.js';
import { GameHUD } from './ui/game-hud.js';
import { MenuUI } from './ui/menu-ui.js';

const SPAWN_X = 1;


export enum GameState {
  Menu = 'menu',
  Playing = 'playing',
  Complete = 'complete'
}

interface SideScrollerGameModeOptions extends ENGINE.GameModeOptions {
  targetSections?: number; // Number of sections to complete
  chunkSize?: number; // Size of each level chunk
  uiContainer: HTMLElement;
}

@ENGINE.GameClass()
export class SideScrollerGameMode extends ENGINE.GameMode<SideScrollerGameModeOptions> {

  // Game state management
  private currentState: GameState = GameState.Menu;
  private gameStartTime: number = 0;
  private sectionsCompleted: number = 0;
  private targetSections: number = GAME_CONFIG.TARGET_SECTIONS;

  // Game nodes (stored to manage spawning/despawning)
  private playerPawn: AdvancedSideScrollerPlayer | null = null;
  private levelGenerator: AdvancedLevelGenerator | null = null;

  // UI nodes
  private menuUI: MenuUI | null = null;
  private endGameUI: EndGameUI | null = null;
  private gameHUD: GameHUD | null = null;


  // Game configuration
  private chunkSize: number = LEVEL_CONFIG.CHUNK_SIZE;

  constructor() {
    super();
  }

  public override initialize(options?: SideScrollerGameModeOptions): void {
    super.initialize(options);
    this.targetSections = options?.targetSections ?? GAME_CONFIG.TARGET_SECTIONS;
    this.chunkSize = options?.chunkSize ?? LEVEL_CONFIG.CHUNK_SIZE;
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
    // Initialize Menu UI
    this.menuUI = new MenuUI(this.options.uiContainer);
    this.menuUI.onStartGame.add(() => {
      this.transitionToState(GameState.Playing);
    });

    // Initialize Game HUD with target sections
    this.gameHUD = new GameHUD(this.options.uiContainer, this.targetSections);

    // Initialize End Game UI with target sections
    this.endGameUI = new EndGameUI(this.options.uiContainer, this.targetSections);
    this.endGameUI.onPlayAgain.add(() => {
      this.transitionToState(GameState.Playing);
    });
    this.endGameUI.onBackToMenu.add(() => {
      this.transitionToState(GameState.Menu);
    });
  }

  private transitionToState(newState: GameState): void {
    console.log(`Transitioning from ${this.currentState} to ${newState}`);

    // Clean up current state
    this.exitCurrentState();

    // Set new state
    this.currentState = newState;

    // Enter new state
    this.enterNewState();

    this.menuUI?.setVisible(newState === GameState.Menu);
    this.gameHUD?.setVisible(newState === GameState.Playing);
  }

  private exitCurrentState(): void {
    switch (this.currentState) {
      case GameState.Menu:
        break;

      case GameState.Playing:
        this.cleanupGameplayNodes();
        break;

      case GameState.Complete:
        this.endGameUI?.hide();
        break;
    }
  }

  private enterNewState(): void {
    switch (this.currentState) {
      case GameState.Menu:
        break;

      case GameState.Playing:
        this.startGameplay();
        break;

      case GameState.Complete:
        this.showEndGameResults();
        break;
    }
  }

  // eslint-disable-next-line custom/require-super-call -- the demo spawns its own pawn class instead of the configured pawn factory
  public override getPawnFactory(): () => Promise<ENGINE.Pawn> {
    return async () => AdvancedSideScrollerPlayer.create();
  }

  // eslint-disable-next-line custom/require-super-call -- the demo spawns and possesses its own pawn instead of PlayerStart based spawning
  public override async restartPlayer(controller: ENGINE.DefaultPlayerController): Promise<void> {
    const world = this.getWorld();
    if (!world) return;

    // Only spawn when gameplay is active; the engine also calls this at startup
    // (before beginPlay transitions to Menu), so guard to avoid spawning early.
    if (this.currentState !== GameState.Playing) return;

    // Destroy stale pawn so any owned resources (UI, etc.) clean up properly
    if (this.playerPawn) {
      this.playerPawn.destroy();
      this.playerPawn = null;
    }

    // Spawn the pawn at the correct position (no PlayerStart nodes in this game)
    this.playerPawn = AdvancedSideScrollerPlayer.create({
      position: new THREE.Vector3(SPAWN_X, GAME_CONFIG.CHARACTER_SCALE * ENGINE.CHARACTER_HEIGHT / 2, 0)
    });
    world.add(this.playerPawn);
    controller.possess(this.playerPawn);

    // Hook debug toggle into the controller's key events (guard against duplicate listeners)
    controller.onKeyDown.add((event: KeyboardEvent) => {
      if (event.code === 'KeyV') {
        this.toggleDebugVisualization();
        return true;
      }
      return false;
    });

    // Refine spawn position once physics is ready
    this.setInitialPlayerPosition(SPAWN_X);
  }

  private startGameplay(): void {
    const world = this.getWorld();
    if (!world) return;

    console.log('Starting gameplay...');

    // Reset game state
    this.gameStartTime = Date.now();
    this.sectionsCompleted = 0;

    // Respawn player at the start position
    const controller = world.getNode(ENGINE.DefaultPlayerController);
    if (controller) {
      this.restartPlayer(controller);
    }

    // Create level generator
    this.createLevel();

    // Show HUD and start updates
    this.gameHUD?.updateProgress(this.sectionsCompleted, this.targetSections);
    this.gameHUD?.startAutoUpdate(this.gameStartTime);

    console.log('Gameplay started successfully');
  }

  private createLevel(): void {
    const world = this.getWorld();
    if (!world) return;

    // Create the level generator with custom configuration
    this.levelGenerator = new AdvancedLevelGenerator(world, {
      chunkSize: this.chunkSize,
      chunksAhead: LEVEL_CONFIG.CHUNKS_AHEAD,
      chunksBehind: LEVEL_CONFIG.CHUNKS_BEHIND,
      platformHeightRange: LEVEL_CONFIG.PLATFORM_HEIGHT_RANGE,
      platformWidthRange: LEVEL_CONFIG.PLATFORM_WIDTH_RANGE,
      obstacleHeightRange: LEVEL_CONFIG.OBSTACLE_HEIGHT_RANGE,
      chunkMargin: LEVEL_CONFIG.CHUNK_MARGIN,
      minSpacing: LEVEL_CONFIG.MIN_SPACING,
      enableDebugVisualization: false
    });

    // Create the infinite ground
    this.levelGenerator.createInfiniteGround();

    // Generate initial level chunks
    this.levelGenerator.generateInitialChunks();
  }

  private cleanupGameplayNodes(): void {
    const world = this.getWorld();
    if (!world) return;

    // Destroy player pawn so any owned resources clean up (controller is managed by the engine)
    if (this.playerPawn) {
      this.playerPawn.destroy();
      this.playerPawn = null;
    }

    // Clean up level generator
    if (this.levelGenerator) {
      // Remove all level chunks
      const chunks = this.levelGenerator.getLevelChunks();
      chunks.forEach(chunk => {
        chunk.nodes.forEach(node => node.destroy());
        if (chunk.debugNodes) {
          chunk.debugNodes.forEach(node => node.destroy());
        }
      });
      this.levelGenerator = null;
    }
  }

  private showEndGameResults(): void {
    const finalTime = (Date.now() - this.gameStartTime) / 1000;
    this.endGameUI?.show(finalTime, this.sectionsCompleted);
  }

  public override tickPrePhysics(deltaTime: number): void {
    super.tickPrePhysics(deltaTime);
    this.updateGameplay();
  }

  private updateGameplay(): void {
    if (!this.playerPawn || !this.levelGenerator) return;

    // Update level generation based on player position
    const playerX = this.playerPawn.getWorldPosition().x;
    this.levelGenerator.updateLevel(playerX);

    // Update health display
    const statsNode = this.playerPawn.getNode(ENGINE.CharacterStatsNode);
    if (statsNode && this.gameHUD) {
      const currentHealth = statsNode.getCurrentHealth();
      const maxHealth = statsNode.getMaxHealth();
      this.gameHUD.updateHealth(currentHealth, maxHealth);
    }

    // Check progress (every chunk represents a section)
    // Player starts at x=0 in section 0 (not completed any sections yet)
    // When they reach x=50, they complete section 1
    // When they reach x=100, they complete section 2, etc.
    const currentSection = Math.floor(Math.max(0, playerX) / this.chunkSize);

    if (currentSection > this.sectionsCompleted) {
      this.sectionsCompleted = currentSection;
      this.gameHUD?.updateProgress(this.sectionsCompleted, this.targetSections);

      console.log(`Section completed: ${this.sectionsCompleted}/${this.targetSections} (Player X: ${playerX.toFixed(1)})`);

      // Check if game is complete
      if (this.sectionsCompleted >= this.targetSections) {
        console.log('Game completed!');
        this.transitionToState(GameState.Complete);
      }
    }
  }

  /**
   * Sets the initial position of the player.
   * @param spawnX - The X coordinate to spawn the player at.
   */
  private setInitialPlayerPosition(spawnX: number): void {
    const groundHeight = this.findGroundHeightAtX(spawnX);
    if (groundHeight !== null) {
      this.playerPawn?.setWorldPosition(new THREE.Vector3(spawnX, groundHeight + GAME_CONFIG.CHARACTER_SCALE * ENGINE.CHARACTER_HEIGHT / 2, 0));
    } else {
      this.getWorld()?.runInNextTick(() => {
        this.setInitialPlayerPosition(spawnX);
      });
    }
  }

  /**
   * Performs a hit test to find the ground height at a given X coordinate
   * @param x - The X coordinate to test
   * @returns The Y coordinate of the ground surface, or null if no ground is found
   */
  private findGroundHeightAtX(x: number): number | null {
    if (!this.getWorld()) return null;

    // Start from a high position and cast downward
    const rayOrigin = new THREE.Vector3(x, 50, 0);
    const rayDirection = new THREE.Vector3(0, -1, 0); // Downward

    const hit = this.getPhysicsEngine()?.raycast({
      origin: rayOrigin,
      direction: rayDirection,
      maxDistance: 100, // Cast ray down 100 units
    });

    if (hit) {
      // Return the Y coordinate of the hit location (top surface of ground)
      return hit.hitLocation.y;
    }

    return null;
  }

  // Handle debug visualization toggle
  public toggleDebugVisualization(): void {
    if (this.levelGenerator && this.currentState === GameState.Playing) {
      this.levelGenerator.toggleDebugVisualization();
      const isEnabled = this.levelGenerator.isDebugVisualizationEnabled();
      console.log(`Debug visualization ${isEnabled ? 'enabled' : 'disabled'}`);
    }
  }

  // Getters for current state
  public getCurrentState(): GameState {
    return this.currentState;
  }

  public getSectionsCompleted(): number {
    return this.sectionsCompleted;
  }

  public getTargetSections(): number {
    return this.targetSections;
  }

  // Cleanup when game mode is destroyed
  public override endPlay(): boolean {
    if (!super.endPlay()) {
      return false;
    }
    // Clean up UI nodes
    this.menuUI?.destroy();
    this.endGameUI?.destroy();
    this.gameHUD?.destroy();


    // Clean up gameplay nodes if still present
    this.cleanupGameplayNodes();

    return true;
  }
}
