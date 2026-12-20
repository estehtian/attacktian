/**
 * ExitTriggerNode - level exit zone; starts disabled, enabled by FpsObjectiveGameMode
 * when all enemies are defeated. Fires onPlayerReachedExit on overlap.
 *
 * Marker + TriggerZone are class-owned defaults (ExitMarker / ExitTriggerNode).
 * Prefabs may tweak values; postLoad recreates them if missing.
 *
 * Online, the server owns the exit: it enables it, detects the player reaching it and
 * replicates `isExitEnabled`, so every client (late joiners too) shows the marker. The
 * reached sound reaches clients as a multicast RPC. In single player the one machine
 * is the server.
 */

import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { GameSfxUrls, playSfx } from '../audio/game-audio.js';
import { suppressTriggerZoneDebugVisual } from '../game/suppress-trigger-debug-visual.js';

@ENGINE.GameClass()
export class ExitTriggerNode extends ENGINE.PrimitiveNode {

  /** Fired when the player enters a live exit zone. */
  public static readonly onPlayerReachedExit = new ENGINE.Delegate<[], void>();

  @ENGINE.property({ type: 'number', category: 'Exit', min: 0, max: 1, step: 0.05 })
  public activeOpacity: number = 0.5;

  @ENGINE.property({ description: 'URL played when the exit is triggered', category: 'Audio' })
  public triggeredSoundUrl: string = GameSfxUrls.exitTriggered;

  /** Written by the server; every client shows the marker while it is true. */
  @ENGINE.property({ replicate: true, transient: true, hidden: true, net: { netType: 'bool' } })
  public isExitEnabled: boolean = false;

  private trigger: ENGINE.TriggerZoneNode | null = null;
  private markerMesh: ENGINE.MeshNode | null = null;
  private markerMat: THREE.MeshStandardMaterial | null = null;
  /** One-shot latch so overlap cannot double-fire level complete. */
  private hasTriggered: boolean = false;
  private isOverlapBound: boolean = false;
  private readonly onOverlapHandler = (node: ENGINE.SceneNode, _zone?: ENGINE.TriggerZoneNode): void => {
    this.handleOverlap(node);
  };

  constructor() {
    super();
    this.isRoot = true;
    this.replicated = true;
  }

  public override initialize(options?: ENGINE.PrimitiveNodeOptions): void {
    super.initialize(options);
    this.ensureDefaultComponents();
  }

  public override postLoad(): void {
    super.postLoad();
    this.ensureDefaultComponents();
  }

  public override beginPlay(): boolean {
    if (!super.beginPlay()) return false;
    this.ensureDefaultComponents();
    // Keep the trigger's wireframe debug mesh out of Play (see suppressTriggerZoneDebugVisual).
    if (this.trigger) {
      suppressTriggerZoneDebugVisual(this.trigger);
    }
    if (this.trigger && !this.isOverlapBound) {
      this.trigger.onActorEntered.add(this.onOverlapHandler);
      this.isOverlapBound = true;
    }
    return true;
  }

  public override endPlay(): boolean {
    if (!super.endPlay()) return false;
    if (this.trigger && this.isOverlapBound) {
      this.trigger.onActorEntered.remove(this.onOverlapHandler);
      this.isOverlapBound = false;
    }
    return true;
  }

  private ensureDefaultComponents(): void {
    const existingMarker = this.getNodes(ENGINE.MeshNode).find(
      (m) => m.name === 'ExitMarker' && !(m instanceof ENGINE.TriggerZoneNode),
    );
    if (existingMarker) {
      this.markerMesh = existingMarker;
    } else if (!this.markerMesh) {
      this.markerMat = new THREE.MeshStandardMaterial({
        color: 0x00aaff,
        emissive: 0x003366,
        transparent: true,
        opacity: 0.0,
      });
      this.markerMesh = ENGINE.MeshNode.create({
        name: 'ExitMarker',
        geometry: new THREE.BoxGeometry(2, 3, 0.1),
        material: this.markerMat,
        physicsOptions: { collisionProfile: 'NoCollision' },
      });
      this.add(this.markerMesh);
    }

    if (this.markerMesh?.material instanceof THREE.MeshStandardMaterial) {
      this.markerMat = this.markerMesh.material;
    }

    const existingTrigger = this.getNodes(ENGINE.TriggerZoneNode).find(
      (t) => t.name === 'ExitTrigger',
    );
    if (existingTrigger) {
      this.trigger = existingTrigger;
    } else {
      this.trigger = ENGINE.TriggerZoneNode.create({
        name: 'ExitTrigger',
        filter: ENGINE.TriggerFilter.PlayerOnly,
        scale: new THREE.Vector3(2.5, 4, 1.5),
        physicsOptions: {
          enabled: true,
          generateCollisionEvents: true,
          collisionProfile: 'Trigger',
        },
      });
      this.add(this.trigger);
    }
  }

  /** Server: called by the objective (ObjectiveTracker) when all enemies are defeated. */
  public setEnabled(enabled: boolean): void {
    if (!ENGINE.NetRuntime.isServer()) return;
    this.isExitEnabled = enabled;
    this.applyMarker();

    // Enter does not re-fire for someone who never left the zone — complete now.
    if (enabled && this.trigger) {
      for (const node of this.trigger.getActorsInZone()) {
        this.handleOverlap(node);
      }
    }
  }

  /** Server: lock the exit for a new run. */
  public reset(): void {
    if (!ENGINE.NetRuntime.isServer()) return;
    this.hasTriggered = false;
    this.setEnabled(false);
  }

  /** Clients: show or hide the marker the server enabled. */
  public onRepExitEnabled(): void {
    this.applyMarker();
  }

  /** Everyone else hears the exit being reached. */
  @ENGINE.MulticastRPC()
  public multicastExitReached(): void {
    if (ENGINE.NetRuntime.isServer()) return;
    playSfx(this.getWorld(), this.triggeredSoundUrl);
  }

  /** The exit marker is visible while the exit is enabled. */
  private applyMarker(): void {
    if (!this.markerMat) return;
    this.markerMat.opacity = this.isExitEnabled ? this.activeOpacity : 0.0;
    this.markerMat.needsUpdate = true;
  }

  private handleOverlap(node: ENGINE.SceneNode): void {
    // Clients see the trigger too; only the server decides that the exit was reached.
    if (!ENGINE.NetRuntime.isServer()) return;
    if (!this.isExitEnabled || this.hasTriggered) return;
    // Enemies extend FpsPawn — require a player-controlled pawn.
    if (!node.isPlayerControlled()) return;

    this.hasTriggered = true;
    this.setEnabled(false);
    if (!ENGINE.NetRuntime.isHeadless()) {
      playSfx(this.getWorld(), this.triggeredSoundUrl);
    }
    if (ENGINE.NetRuntime.isDedicatedServer()) {
      this.multicastExitReached();
    }
    ExitTriggerNode.onPlayerReachedExit.invoke();
  }
}
