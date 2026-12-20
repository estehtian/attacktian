/**
 * EnemyPatrolWaypointNode - editor-placed patrol zone for enemy AI.
 * Enemies pick a random global waypoint, sample a navmesh point inside
 * its radius, and move there.
 */

import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import type { EditorPropertyChangedResult } from '@gnsx/genesys.js';

const RING_SEGMENTS = 64;
const RING_Y_OFFSET = 0.02;
const COLOR_DEFAULT = 0x44ff88;
const COLOR_SELECTED = 0x88ffcc;
const OPACITY_DEFAULT = 0.45;
const OPACITY_SELECTED = 0.9;

@ENGINE.GameClass()
export class EnemyPatrolWaypointNode extends ENGINE.SceneNode {

  /** Max offset from waypoint center when sampling a navmesh destination. */
  @ENGINE.property({ type: 'number', category: 'Patrol', min: 0.5, max: 30, step: 0.5 })
  public radius: number = 5;

  private editorMarker: THREE.ArrowHelper | null = null;
  private editorRing: THREE.Line | null = null;
  private editorRingMaterial: THREE.LineBasicMaterial | null = null;
  private isEditorSelected: boolean = false;

  constructor() {
    super();
    this.isRoot = true;
  }

  public override beginPlay(): boolean {
    if (!super.beginPlay()) return false;
    // ArrowHelper cones use MeshBasicMaterial — hide in PIE/play (WebGPU MRT).
    if (this.editorMarker) {
      this.editorMarker.visible = false;
      this.editorMarker.layers.disableAll();
    }
    if (this.editorRing) {
      this.editorRing.visible = false;
      this.editorRing.layers.disableAll();
    }
    return true;
  }

  // ── Editor helpers ─────────────────────────────────────────────────────────

  public override onEditorAddToWorld(): void {
    super.onEditorAddToWorld();
    this.createEditorMarker();
    this.createEditorRing();
  }

  public override onEditorRemoveFromWorld(): void {
    this.disposeEditorMarker();
    this.disposeEditorRing();
    super.onEditorRemoveFromWorld();
  }

  public override onEditorPropertyChanged(
    path: string,
    _value: unknown,
    _result: EditorPropertyChangedResult,
  ): void {
    super.onEditorPropertyChanged(path, _value, _result);
    if (path === 'radius') {
      this.rebuildEditorRing();
    }
  }

  public override onEditorSelectedChanged(isSelected: boolean, _selectedNodes: readonly ENGINE.SceneNode[]): void {
    super.onEditorSelectedChanged(isSelected, _selectedNodes);
    this.isEditorSelected = isSelected;
    this.updateRingAppearance();
  }

  public override getEditorClassIcon(): string | null {
    return 'Icon_PlayerStart';
  }

  private createEditorMarker(): void {
    const arrow = new THREE.ArrowHelper(
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(0, RING_Y_OFFSET, 0),
      1.5,
      0x44ff88,
    );
    arrow.setTransient(true);
    arrow.line.geometry = arrow.line.geometry.clone();
    arrow.cone.geometry = arrow.cone.geometry.clone();
    this.add(arrow);
    this.editorMarker = arrow;
  }

  private disposeEditorMarker(): void {
    if (!this.editorMarker) return;
    this.editorMarker.removeFromParent();
    this.editorMarker.dispose();
    this.editorMarker = null;
  }

  private createEditorRing(): void {
    const geometry = this.buildRingGeometry(this.radius);
    const material = new THREE.LineBasicMaterial({
      color: COLOR_DEFAULT,
      transparent: true,
      opacity: OPACITY_DEFAULT,
      depthTest: false,
    });
    const ring = new THREE.Line(geometry, material);
    ring.setTransient(true);
    this.add(ring);
    this.editorRing = ring;
    this.editorRingMaterial = material;
    this.updateRingAppearance();
  }

  private rebuildEditorRing(): void {
    if (!this.editorRing) return;
    this.editorRing.geometry.dispose();
    this.editorRing.geometry = this.buildRingGeometry(this.radius);
  }

  private disposeEditorRing(): void {
    if (!this.editorRing) return;
    this.editorRing.removeFromParent();
    this.editorRing.geometry.dispose();
    this.editorRingMaterial?.dispose();
    this.editorRing = null;
    this.editorRingMaterial = null;
  }

  private buildRingGeometry(radius: number): THREE.BufferGeometry {
    const safeRadius = Math.max(0.5, radius);
    const points: THREE.Vector3[] = [];
    for (let i = 0; i <= RING_SEGMENTS; i++) {
      const theta = (i / RING_SEGMENTS) * Math.PI * 2;
      points.push(new THREE.Vector3(
        Math.cos(theta) * safeRadius,
        RING_Y_OFFSET,
        Math.sin(theta) * safeRadius,
      ));
    }
    return new THREE.BufferGeometry().setFromPoints(points);
  }

  private updateRingAppearance(): void {
    if (!this.editorRingMaterial) return;
    this.editorRingMaterial.color.setHex(this.isEditorSelected ? COLOR_SELECTED : COLOR_DEFAULT);
    this.editorRingMaterial.opacity = this.isEditorSelected ? OPACITY_SELECTED : OPACITY_DEFAULT;
  }
}
