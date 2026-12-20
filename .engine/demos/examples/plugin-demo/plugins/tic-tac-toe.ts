import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

enum GamePiece {
  Empty = 0,
  X = 1,
  O = 2
}

interface RestartButtonOptions extends ENGINE.SceneNodeOptions {
}

class RestartButton extends ENGINE.SceneNode {


  private vrInteractable!: ENGINE.VRInteractableNode;
  private onRestart?: () => void;

  constructor() {
    super();
    this.isRoot = true;
    const mesh = ENGINE.MeshNode.create({
      name: 'ButtonMesh',
      geometry: new THREE.BoxGeometry(1, 0.3, 0.3),
      material: new THREE.MeshStandardMaterial({
        color: 'green',
        emissive: new THREE.Color(0.1, 0.3, 0.1)
      }),
      physicsOptions: {
        motionType: ENGINE.PhysicsMotionType.Static,
        generateCollisionEvents: true,
      }
    });
    this.add(mesh);
  }

  public override initialize(options?: RestartButtonOptions): void {
    super.initialize(options);

    this.castShadow = true;
    this.receiveShadow = true;

    // Add VR interaction support
    this.vrInteractable = ENGINE.VRInteractableNode.create({
      name: 'RestartButtonInteractable',
      vrInteractionRange: 10,
      vrInteractionButton: ENGINE.XRButton.Trigger,
    });
    this.add(this.vrInteractable);
  }

  public getVRInteractable(): ENGINE.VRInteractableNode {
    return this.vrInteractable;
  }

  public setOnRestart(callback: () => void): void {
    this.onRestart = callback;
  }

  public restart(): void {
    this.onRestart?.();
  }
}

interface GameTileOptions extends ENGINE.SceneNodeOptions {
  tileIndex?: number;
}

class GameTile extends ENGINE.SceneNode {


  private tileIndex!: number;
  private piece: GamePiece = GamePiece.Empty;
  private pieceNode: ENGINE.SceneNode | null = null;
  private isHovered: boolean = false;
  private originalMaterial!: THREE.Material;
  private hoverMaterial!: THREE.Material;
  private vrInteractable!: ENGINE.VRInteractableNode;

  constructor() {
    super();
    this.isRoot = true;
    const geometry = new THREE.BoxGeometry(0.9, 0.1, 0.9);
    const material = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0.8, 0.8, 0.9),
      roughness: 0.3,
      metalness: 0.1
    });

    const mesh = ENGINE.MeshNode.create({
      name: 'TileMesh',
      geometry,
      material,
      physicsOptions: {
        motionType: ENGINE.PhysicsMotionType.Static,
        generateCollisionEvents: true,
      }
    });
    this.add(mesh);
  }

  public override initialize(options?: GameTileOptions): void {
    super.initialize(options);

    this.tileIndex = options?.tileIndex ?? this.tileIndex;

    const meshNode = this.getNode(ENGINE.MeshNode)!;
    this.originalMaterial = meshNode.material as THREE.Material;
    this.hoverMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0.9, 0.9, 1.0),
      roughness: 0.3,
      metalness: 0.1
    });

    // Add VR interaction support
    this.vrInteractable = ENGINE.VRInteractableNode.create({
      name: 'TileInteractable',
      vrInteractionRange: 10,
      vrInteractionButton: ENGINE.XRButton.Trigger,
    });
    this.add(this.vrInteractable);

    this.castShadow = true;
    this.receiveShadow = true;
  }

  public getTileIndex(): number {
    return this.tileIndex;
  }

  public getVRInteractable(): ENGINE.VRInteractableNode {
    return this.vrInteractable;
  }

  public getPiece(): GamePiece {
    return this.piece;
  }

  public canPlacePiece(): boolean {
    return this.piece === GamePiece.Empty;
  }

  public placePiece(piece: GamePiece): boolean {
    if (!this.canPlacePiece()) return false;

    this.piece = piece;
    this.createPieceNode(piece);
    return true;
  }

  public clearPiece(): void {
    this.piece = GamePiece.Empty;
    if (this.pieceNode) {
      this.pieceNode.destroy();
      this.pieceNode = null;
    }
  }

  public setHovered(hovered: boolean): void {
    if (this.isHovered === hovered) return;

    this.isHovered = hovered;
    const meshNode = this.getNode(ENGINE.MeshNode)!;
    meshNode.material = hovered ? this.hoverMaterial : this.originalMaterial;
  }

  private createPieceNode(piece: GamePiece): void {
    const world = this.getWorld();
    if (!world) return;

    // Position piece on the other side of the tile
    const position = this.getWorldPosition().clone();
    position.z += 0.15; // Move to the back side of the tile

    if (piece === GamePiece.X) {
      // Create X using two intersecting boxes
      this.pieceNode = ENGINE.SceneNode.create({
        isRoot: true,
        position,
        children: [ENGINE.MeshNode.create({
          name: 'PieceRoot',
          geometry: new THREE.BoxGeometry(0.1, 0.1, 0.1), // Dummy geometry
          material: new THREE.MeshStandardMaterial({ color: 'red', transparent: true, opacity: 0 }),
        })],
      });

      const bar1 = ENGINE.MeshNode.create({
        name: 'XBar1',
        geometry: new THREE.BoxGeometry(0.6, 0.1, 0.1),
        material: new THREE.MeshStandardMaterial({ color: 'red' }),
        rotation: new THREE.Euler(0, 0, Math.PI / 4),
      });

      const bar2 = ENGINE.MeshNode.create({
        name: 'XBar2',
        geometry: new THREE.BoxGeometry(0.6, 0.1, 0.1),
        material: new THREE.MeshStandardMaterial({ color: 'red' }),
        rotation: new THREE.Euler(0, 0, -Math.PI / 4),
      });

      this.pieceNode.add(bar1, bar2);
    } else if (piece === GamePiece.O) {
      // Create O using a torus - no rotation so it appears as a circle on the vertical board
      this.pieceNode = ENGINE.MeshNode.create({
        isRoot: true,
        position,
        name: 'OShape',
        geometry: new THREE.TorusGeometry(0.25, 0.05, 8, 16),
        material: new THREE.MeshStandardMaterial({ color: 'blue' }),
      });
    }

    if (this.pieceNode) {
      this.pieceNode.castShadow = true;
      world.add(this.pieceNode);
    }
  }

  public override endPlay(): boolean {
    if (!super.endPlay()) {
      return false;
    }
    if (this.pieceNode) {
      this.pieceNode.destroy();
      this.pieceNode = null;
    }
    return true;
  }
}

class TicTacToeBoard extends ENGINE.SceneNode {
  private tiles: GameTile[] = [];
  private currentPlayer: GamePiece = GamePiece.X;
  private gameWon: boolean = false;
  private gameWinner: GamePiece = GamePiece.Empty;
  private restartButton: RestartButton | null = null;

  constructor() {
    super();
    this.isRoot = true;
    const mesh = ENGINE.MeshNode.create({
      name: 'BoardRoot',
      geometry: new THREE.BoxGeometry(0.1, 0.1, 0.1),
      material: new THREE.MeshStandardMaterial({
        transparent: true,
        opacity: 0
      }),
    });
    this.add(mesh);
  }

  public override beginPlay(): boolean {
    if (!super.beginPlay()) {
      return false;
    }
    this.createBoard();
    this.setupInputHandling();

    return true;
  }

  private createBoard(): void {
    const world = this.getWorld();
    if (!world) return;

    // Create 3x3 grid of tiles
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) {
        const tileIndex = row * 3 + col;
        const localPosition = new THREE.Vector3(
          (col - 1) * 1.1,
          (row - 1) * 1.1,
          0
        );

        const tile = GameTile.create({
          position: localPosition, // Local position relative to board
          rotation: new THREE.Euler(Math.PI / 2, 0, 0),
          tileIndex,
        });

        this.tiles.push(tile);
        world.add(tile);

        // Directly attach to this board's root node
        this.add(tile);
      }
    }
  }

  private setupInputHandling(): void {
    const world = this.getWorld();
    if (!world) return;

    const inputManager = world.inputManager;

    // Set up VR interaction for each tile
    this.tiles.forEach((tile) => {
      const vrInteractable = tile.getVRInteractable();
      vrInteractable.onInteract.add((hand: 'left' | 'right') => {
        if (!this.gameWon) {
          this.handleTileClick(tile);
        }
        return true;
      });
    });

    // Set up restart button VR interaction (will be created when needed)
    this.setupRestartButtonInteraction();

    // Create an input handler for mouse/keyboard interaction
    const gameInputHandler: ENGINE.IInputHandler = {
      handleKeyDown: () => false,
      handleKeyUp: () => false,
      handleMouseDown: (button: ENGINE.MouseButton, e: MouseEvent) => {
        if (button !== ENGINE.MouseButton.Left) return false;

        this.handleMouseInteraction(e);
        return false; // Allow other handlers to process
      },
      handleMouseUp: () => false,
      handleMouseMove: (e: MouseEvent) => {
        if (this.gameWon) return false;

        this.handleMouseHover(e);
        return false; // Allow other handlers to process
      },
      handleMouseClick: () => false,
      setInputManager: () => {},
    };

    inputManager.addInputHandler(gameInputHandler);
  }

  private handleMouseInteraction(e: MouseEvent): void {
    const world = this.getWorld();
    if (!world) return;

    const raycaster = new THREE.Raycaster();
    const camera = world.getActiveCamera();
    if (!camera) return;

    // Convert mouse coordinates to normalized device coordinates
    const rect = (e.target as HTMLElement).getBoundingClientRect();
    const mouse = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );

    raycaster.setFromCamera(mouse, camera);

    // Check for restart button first
    if (this.restartButton) {
      const buttonMesh = (this.restartButton.getNode(ENGINE.MeshNode)!).mesh;
      const buttonIntersects = raycaster.intersectObject(buttonMesh);
      if (buttonIntersects.length > 0) {
        this.restartButton.restart();
        return;
      }
    }

    // Check for tile intersection
    if (!this.gameWon) {
      for (const tile of this.tiles) {
        const meshNode = tile.getNode(ENGINE.MeshNode)!;
        const mesh = meshNode.mesh;
        const intersects = raycaster.intersectObject(mesh);

        if (intersects.length > 0) {
          this.handleTileClick(tile);
          break;
        }
      }
    }
  }

  private handleMouseHover(e: MouseEvent): void {
    const world = this.getWorld();
    if (!world) return;

    const raycaster = new THREE.Raycaster();
    const camera = world.getActiveCamera();
    if (!camera) return;

    const rect = (e.target as HTMLElement).getBoundingClientRect();
    const mouse = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );

    raycaster.setFromCamera(mouse, camera);

    // Reset all hover states
    this.tiles.forEach(tile => tile.setHovered(false));

    // Check for tile intersection
    for (const tile of this.tiles) {
      if (!tile.canPlacePiece()) continue;

      const meshNode = tile.getNode(ENGINE.MeshNode)!;
      const mesh = meshNode.mesh;
      const intersects = raycaster.intersectObject(mesh);

      if (intersects.length > 0) {
        tile.setHovered(true);
        break;
      }
    }
  }

  private handleTileClick(tile: GameTile): void {
    if (!tile.canPlacePiece() || this.gameWon) return;

    // Place the piece
    if (tile.placePiece(this.currentPlayer)) {
      // Check for win
      if (this.checkWin()) {
        this.gameWon = true;
        this.gameWinner = this.currentPlayer;
        console.log(`Player ${this.currentPlayer === GamePiece.X ? 'X' : 'O'} wins!`);
        this.showRestartButton();
      } else if (this.checkDraw()) {
        this.gameWon = true;
        console.log('It\'s a draw!');
        this.showRestartButton();
      } else {
        // Switch players
        this.currentPlayer = this.currentPlayer === GamePiece.X ? GamePiece.O : GamePiece.X;
      }
    }
  }

  private checkWin(): boolean {
    const board = this.tiles.map(tile => tile.getPiece());

    // Check rows
    for (let row = 0; row < 3; row++) {
      if (board[row * 3] !== GamePiece.Empty &&
          board[row * 3] === board[row * 3 + 1] &&
          board[row * 3] === board[row * 3 + 2]) {
        return true;
      }
    }

    // Check columns
    for (let col = 0; col < 3; col++) {
      if (board[col] !== GamePiece.Empty &&
          board[col] === board[col + 3] &&
          board[col] === board[col + 6]) {
        return true;
      }
    }

    // Check diagonals
    if (board[0] !== GamePiece.Empty &&
        board[0] === board[4] &&
        board[0] === board[8]) {
      return true;
    }

    if (board[2] !== GamePiece.Empty &&
        board[2] === board[4] &&
        board[2] === board[6]) {
      return true;
    }

    return false;
  }

  private checkDraw(): boolean {
    return this.tiles.every(tile => !tile.canPlacePiece());
  }

  private showRestartButton(): void {
    if (this.restartButton) return; // Already showing

    const world = this.getWorld();
    if (!world) return;

    // Position button above the board
    const buttonPosition = this.getWorldPosition().clone();
    buttonPosition.y += 2;

    this.restartButton = RestartButton.create({
      position: buttonPosition,
    });
    this.restartButton.setOnRestart(() => this.restartGame());

    world.add(this.restartButton);
    this.add(this.restartButton);

    // Set up VR interaction for restart button
    const vrInteractable = this.restartButton.getVRInteractable();
    vrInteractable.onInteract.add((hand: 'left' | 'right') => {
      this.restartButton?.restart();
      return true;
    });
  }

  private setupRestartButtonInteraction(): void {
    // This will be called when the restart button is created
  }

  private restartGame(): void {
    // Reset game state
    this.gameWon = false;
    this.gameWinner = GamePiece.Empty;
    this.currentPlayer = GamePiece.X;

    // Clear all tiles
    this.tiles.forEach(tile => {
      tile.clearPiece();
    });

    // Hide restart button
    if (this.restartButton) {
      this.restartButton.destroy();
      this.restartButton = null;
    }

    console.log('Game restarted!');
  }

  public override endPlay(): boolean {
    if (!super.endPlay()) {
      return false;
    }
    this.tiles.forEach(tile => tile.destroy());
    this.tiles = [];
    if (this.restartButton) {
      this.restartButton.destroy();
      this.restartButton = null;
    }
    return true;
  }
}

export default class TicTacToePlugin implements ENGINE.IPlugin {
  private pluginNodes: ENGINE.SceneNode[] = [];

  // Configuration for the board
  private static readonly BOARD_POSITION = new THREE.Vector3(0, 2, -3);

  public async init(world: ENGINE.World, previousState?: any): Promise<boolean> {
    this.pluginNodes.push(
      TicTacToeBoard.create({
        position: TicTacToePlugin.BOARD_POSITION,
      })
    );
    world.add(...this.pluginNodes);
    return true;
  }

  public async dispose(): Promise<void> {
    this.pluginNodes.forEach((node) => {
      node.destroy();
    });
    this.pluginNodes = [];
    return Promise.resolve();
  }

  public saveState(): any {
    return {};
  }
}
