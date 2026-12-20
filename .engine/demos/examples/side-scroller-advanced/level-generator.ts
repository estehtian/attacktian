import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { LEVEL_CONFIG, PICKUP_CONFIG } from './const.js';
import { CoinPickupNode, HealthPickupNode } from './pickups.js';

// ============================================================================
// DEDICATED NODE CLASSES
// ============================================================================

export interface AdvancedPlatformNodeOptions extends ENGINE.PrimitiveNodeOptions {
  width?: number;
  height?: number;
  depth?: number;
}

@ENGINE.GameClass()
export class AdvancedPlatformNode extends ENGINE.PrimitiveNode {
  constructor() {
    super();
    this.isRoot = true;
  }



  public width: number = 5;
  public height: number = 0.5;
  public depth: number = 3;

  public override initialize(options?: AdvancedPlatformNodeOptions): void {
    super.initialize(options);

    this.width = options?.width ?? this.width;
    this.height = options?.height ?? this.height;
    this.depth = options?.depth ?? this.depth;

    const meshNode = ENGINE.MeshNode.create({
      name: 'PlatformMesh',
      geometry: new THREE.BoxGeometry(this.width, this.height, this.depth),
      material: new THREE.MeshStandardMaterial({
        color: 0x8B4513 // Brown color for platforms
      }),
      physicsOptions: {
        enabled: true,
        motionType: ENGINE.PhysicsMotionType.Static,
        collisionProfile: ENGINE.DefaultCollisionProfile.BlockAll
      }
    });

    meshNode.castShadow = true;
    meshNode.receiveShadow = true;
    this.add(meshNode);
  }
}

export interface AdvancedObstacleNodeOptions extends ENGINE.PrimitiveNodeOptions {
  width?: number;
  height?: number;
  depth?: number;
}

@ENGINE.GameClass()
export class AdvancedObstacleNode extends ENGINE.PrimitiveNode {
  constructor() {
    super();
    this.isRoot = true;
  }



  public width: number = 2;
  public height: number = 4;
  public depth: number = 2;

  public override initialize(options?: AdvancedObstacleNodeOptions): void {
    super.initialize(options);

    this.width = options?.width ?? this.width;
    this.height = options?.height ?? this.height;
    this.depth = options?.depth ?? this.depth;

    const meshNode = ENGINE.MeshNode.create({
      name: 'ObstacleMesh',
      geometry: new THREE.BoxGeometry(this.width, this.height, this.depth),
      material: new THREE.MeshStandardMaterial({
        color: 0x696969 // Gray color for obstacles
      }),
      physicsOptions: {
        enabled: true,
        motionType: ENGINE.PhysicsMotionType.Static,
        collisionProfile: ENGINE.DefaultCollisionProfile.BlockAll
      }
    });

    meshNode.castShadow = true;
    meshNode.receiveShadow = true;
    this.add(meshNode);
  }
}

// ============================================================================
// LEVEL GENERATOR
// ============================================================================

// Interface for tracking level chunks
export interface LevelChunk {
  startX: number;
  endX: number;
  nodes: ENGINE.SceneNode[];
  debugNodes?: ENGINE.SceneNode[]; // Optional debug visualization nodes
}

// Configuration for the level generator
export interface LevelGeneratorOptions {
  chunkSize?: number;
  chunksAhead?: number;
  chunksBehind?: number;
  platformHeightRange?: { min: number; max: number };
  platformWidthRange?: { min: number; max: number };
  obstacleHeightRange?: { min: number; max: number };
  chunkMargin?: number; // Margin at start/end of each chunk
  minSpacing?: number; // Minimum spacing between elements
  enableDebugVisualization?: boolean; // New option for debug visualization
}

// Helper interface for positioned elements
interface PositionedElement {
  x: number;
  width: number;
  height: number;
  type: 'platform' | 'obstacle';
}

export class AdvancedLevelGenerator {
  private world: ENGINE.World;
  // Map of chunk index to chunk
  private levelChunks: Map<number, LevelChunk> = new Map();
  private debugVisualizationEnabled: boolean = false;

  // Configuration
  private chunkSize: number;
  private chunksAhead: number;
  private chunksBehind: number;
  private platformHeightRange: { min: number; max: number };
  private platformWidthRange: { min: number; max: number };
  private obstacleHeightRange: { min: number; max: number };
  private chunkMargin: number;
  private minSpacing: number;

  constructor(world: ENGINE.World, options: LevelGeneratorOptions = {}) {
    this.world = world;

    // Apply defaults
    this.chunkSize = options.chunkSize ?? LEVEL_CONFIG.CHUNK_SIZE;
    this.chunksAhead = options.chunksAhead ?? LEVEL_CONFIG.CHUNKS_AHEAD;
    this.chunksBehind = options.chunksBehind ?? LEVEL_CONFIG.CHUNKS_BEHIND;
    this.platformHeightRange = options.platformHeightRange ?? LEVEL_CONFIG.PLATFORM_HEIGHT_RANGE;
    this.platformWidthRange = options.platformWidthRange ?? LEVEL_CONFIG.PLATFORM_WIDTH_RANGE;
    this.obstacleHeightRange = options.obstacleHeightRange ?? LEVEL_CONFIG.OBSTACLE_HEIGHT_RANGE;
    this.chunkMargin = options.chunkMargin ?? LEVEL_CONFIG.CHUNK_MARGIN;
    this.minSpacing = options.minSpacing ?? LEVEL_CONFIG.MIN_SPACING;
    this.debugVisualizationEnabled = options.enableDebugVisualization ?? false;
  }

  public generateInitialChunks(): void {
    // Generate initial chunks around the origin
    this.updateLevel(0);
  }

  public createInfiniteGround(): void {
    // Create a large ground plane that extends far in both directions
    const groundMesh = ENGINE.MeshNode.create({
      name: 'GroundMesh',
      geometry: new THREE.BoxGeometry(2000, 1, 20), // Very wide ground
      material: new THREE.MeshStandardMaterial({
        color: 0x228B22 // Forest green
      }),
      physicsOptions: {
        enabled: true,
        contributeToParentCollider: true,
      },
    });
    groundMesh.receiveShadow = true;
    const groundNode = ENGINE.PrimitiveNode.create({
      isRoot: true,
      position: new THREE.Vector3(0, -1, 0),
      physicsOptions: {
        enabled: true,
        motionType: ENGINE.PhysicsMotionType.Static,
        collisionProfile: ENGINE.DefaultCollisionProfile.BlockAll
      },
      children: [groundMesh]
    });
    this.world.add(groundNode);
  }

  public updateLevel(playerX: number): void {
    const playerChunkIndex = this.getChunkIndex(playerX);

    const validChunkIndices = [];
    for (let i = playerChunkIndex - this.chunksBehind; i <= playerChunkIndex + this.chunksAhead; i++) {
      this.generateChunk(i);
      validChunkIndices.push(i);
    }

    for (const index of this.levelChunks.keys()) {
      if (!validChunkIndices.includes(index)) {
        this.removeChunk(index);
      }
    }
  }

  public toggleDebugVisualization(): void {
    this.debugVisualizationEnabled = !this.debugVisualizationEnabled;

    if (this.debugVisualizationEnabled) {
      // Add debug visualization to existing chunks
      for (const chunk of this.levelChunks.values()) {
        if (!chunk.debugNodes) {
          chunk.debugNodes = this.createChunkDebugVisualization(chunk.startX);
          this.world.add(...chunk.debugNodes);
        }
      }
    } else {
      // Remove debug visualization from existing chunks
      for (const chunk of this.levelChunks.values()) {
        if (chunk.debugNodes) {
          chunk.debugNodes.forEach(node => node.destroy());
          chunk.debugNodes = undefined;
        }
      }
    }
  }

  public isDebugVisualizationEnabled(): boolean {
    return this.debugVisualizationEnabled;
  }

  private getChunkIndex(x: number): number {
    return Math.floor(x / this.chunkSize);
  }

  private removeChunk(index: number): void {
    const chunk = this.levelChunks.get(index);
    if (chunk) {
      chunk.nodes.forEach(node => node.destroy());
      if (chunk.debugNodes) {
        chunk.debugNodes.forEach(node => node.destroy());
      }
      this.levelChunks.delete(index);
      console.log(`[LevelGenerator] Removed chunk at index ${index}`);
    }
  }

  private generateChunk(index: number): void {
    if (this.levelChunks.has(index)) {
      return;
    }

    const startX = index * this.chunkSize;
    const endX = startX + this.chunkSize;
    const nodes: ENGINE.SceneNode[] = [];

    // Generate positioned elements for this chunk
    const elements = this.generatePositionedElements(startX);

    // Create nodes from positioned elements and spawn pickups on platforms
    elements.forEach(element => {
      if (element.type === 'platform') {
        const platform = this.createPlatform(element.x, element.height, element.width);
        nodes.push(platform);

        // Spawn pickups on this platform based on chance
        this.spawnPickupsOnPlatform(nodes, element);
      } else if (element.type === 'obstacle') {
        nodes.push(this.createObstacle(element.x, element.height));
      }
    });

    // Add all nodes to the world
    this.world.add(...nodes);

    // Track this chunk
    const chunk: LevelChunk = {
      startX,
      endX,
      nodes,
    };

    // Add debug visualization if enabled
    if (this.debugVisualizationEnabled) {
      chunk.debugNodes = this.createChunkDebugVisualization(startX);
      this.world.add(...chunk.debugNodes);
    }

    console.log(`[LevelGenerator] Generated chunk at index ${index}`);
    this.levelChunks.set(index, chunk);
  }

  private spawnPickupsOnPlatform(nodes: ENGINE.SceneNode[], platform: PositionedElement): void {
    // Use a single random roll to determine pickup type
    const randomRoll = Math.random();
    // Health pickups get priority within their chance range
    if (randomRoll < PICKUP_CONFIG.HEALTH_PICKUP.SPAWN_CHANCE) {
      const healthPickup = this.createHealthPickup(
        platform.x,
        platform.height + PICKUP_CONFIG.HEALTH_PICKUP.HOVER_HEIGHT
      );
      nodes.push(healthPickup);
    }
    // Coin pickups spawn in the remaining probability space
    else if (randomRoll < PICKUP_CONFIG.HEALTH_PICKUP.SPAWN_CHANCE + PICKUP_CONFIG.COIN_PICKUP.SPAWN_CHANCE) {
      const coinPickup = this.createCoinPickup(
        platform.x,
        platform.height + PICKUP_CONFIG.COIN_PICKUP.HOVER_HEIGHT
      );
      nodes.push(coinPickup);
    }
    // Otherwise, no pickup spawns (remaining probability space)
  }

  private createHealthPickup(x: number, y: number): ENGINE.SceneNode {
    return HealthPickupNode.create({ position: new THREE.Vector3(x, y, 0) });
  }

  private createCoinPickup(x: number, y: number): ENGINE.SceneNode {
    return CoinPickupNode.create({ position: new THREE.Vector3(x, y, 0) });
  }

  private createChunkDebugVisualization(startX: number): ENGINE.SceneNode[] {
    const debugNodes: ENGINE.SceneNode[] = [];
    const physicsOptions = {
      enabled: false
    };
    // Create chunk boundary wireframe
    const chunkBoundary = ENGINE.MeshNode.create({
      isRoot: true,
      name: 'DebugBoundary',
      position: new THREE.Vector3(startX + this.chunkSize / 2, 3, 0),
      geometry: new THREE.BoxGeometry(
        this.chunkSize,
        LEVEL_CONFIG.DEBUG_VISUALIZATION_HEIGHT,
        LEVEL_CONFIG.DEBUG_VISUALIZATION_DEPTH
      ),
      material: new THREE.MeshBasicMaterial({
        color: LEVEL_CONFIG.DEBUG_VISUALIZATION_COLOR,
        wireframe: true,
        transparent: true,
        opacity: LEVEL_CONFIG.DEBUG_VISUALIZATION_OPACITY
      }),
      physicsOptions
    });

    debugNodes.push(chunkBoundary);
    return debugNodes;
  }

  private generatePositionedElements(startX: number): PositionedElement[] {
    const elements: PositionedElement[] = [];
    const usableWidth = this.chunkSize - (this.chunkMargin * 2); // Leave margin on each side
    const usableStartX = startX + this.chunkMargin;

    // Simple alternating generation: platform -> obstacle -> platform -> obstacle...
    const totalElements = Math.floor(usableWidth / this.minSpacing); // How many elements can fit

    let currentX = usableStartX;
    let isPlatform = true; // Start with platform

    for (let i = 0; i < totalElements && currentX < (startX + this.chunkSize - this.chunkMargin); i++) {
      if (isPlatform) {
        // Generate platform with random dimensions
        const width = this.platformWidthRange.min +
          Math.random() * (this.platformWidthRange.max - this.platformWidthRange.min);
        const height = this.platformHeightRange.min +
          Math.random() * (this.platformHeightRange.max - this.platformHeightRange.min);

        elements.push({
          x: currentX + width / 2, // Center position
          width: width,
          height: height,
          type: 'platform'
        });

        currentX += width + this.minSpacing; // Move past this platform plus spacing

      } else {
        // Generate obstacle with random dimensions
        const width = 1.5 + Math.random() * 1.5; // Random width 1.5-3
        const height = this.obstacleHeightRange.min +
          Math.random() * (this.obstacleHeightRange.max - this.obstacleHeightRange.min);

        elements.push({
          x: currentX + width / 2, // Center position
          width: width,
          height: height,
          type: 'obstacle'
        });

        currentX += width + this.minSpacing; // Move past this obstacle plus spacing
      }

      // Alternate between platform and obstacle
      isPlatform = !isPlatform;
    }

    return elements;
  }

  private createPlatform(x: number, y: number, width: number): ENGINE.SceneNode {
    return AdvancedPlatformNode.create({ position: new THREE.Vector3(x, y, 0), width });
  }

  private createObstacle(x: number, height: number): ENGINE.SceneNode {
    return AdvancedObstacleNode.create({ position: new THREE.Vector3(x, height / 2, 0), width: 2, height });
  }

  public cleanup(): void {
    for (const index of this.levelChunks.keys()) {
      this.removeChunk(index);
    }
    this.levelChunks.clear();
    console.log('[LevelGenerator] Cleaned up');
  }

  // Getters for configuration (useful for debugging or UI)
  public getChunkSize(): number { return this.chunkSize; }
  public getChunksAhead(): number { return this.chunksAhead; }
  public getChunksBehind(): number { return this.chunksBehind; }
  public getLevelChunks(): Map<number, LevelChunk> { return this.levelChunks; }
}