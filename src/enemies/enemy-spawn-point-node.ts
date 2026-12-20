/**
 * EnemySpawnPointNode - marks where enemies should be spawned at game start.
 * Place one or more of these in the scene; FpsObjectiveGameMode will spawn
 * FpsEnemyPawn instances here when a round begins.
 */

import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

@ENGINE.GameClass()
export class EnemySpawnPointNode extends ENGINE.SceneNode {

  /** How many enemies to spawn at this point when the round starts. */
  @ENGINE.property({ type: 'number', category: 'Spawn' })
  public spawnCount: number = 1;

  /** Prefab instantiated at this spawn point when a round starts. */
  @ENGINE.property({ type: 'prefabPath', category: 'Spawn' })
  public enemyPrefabPath: string = '@project/assets/prefabs/fps-enemy-pawn.prefab.json';

  private editorArrow: THREE.ArrowHelper | null = null;

  constructor() {
    super();
    this.isRoot = true;
  }

  /** Resolved prefab path for runtime spawning. */
  public getEnemyPrefabPath(): string {
    return this.enemyPrefabPath;
  }

  public override beginPlay(): boolean {
    if (!super.beginPlay()) return false;
    // ArrowHelper cones use MeshBasicMaterial — hide in PIE/play (WebGPU MRT).
    if (this.editorArrow) {
      this.editorArrow.visible = false;
      this.editorArrow.layers.disableAll();
    }
    return true;
  }

  // ── Editor helpers ─────────────────────────────────────────────────────────

  public override onEditorAddToWorld(): void {
    super.onEditorAddToWorld();

    const arrow = new THREE.ArrowHelper(
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(0, 0.02, 0),
      2,
      0xff4400,
    );
    arrow.setTransient(true);

    // Clone per-instance geometries so dispose() works cleanly on removal
    // (same pattern as engine PlayerStart).
    arrow.line.geometry = arrow.line.geometry.clone();
    arrow.cone.geometry = arrow.cone.geometry.clone();

    this.add(arrow);
    this.editorArrow = arrow;
  }

  public override onEditorRemoveFromWorld(): void {
    if (this.editorArrow) {
      this.editorArrow.removeFromParent();
      this.editorArrow.dispose();
      this.editorArrow = null;
    }
    super.onEditorRemoveFromWorld();
  }

  public override getEditorClassIcon(): string | null {
    return 'Icon_PlayerStart';
  }
}
