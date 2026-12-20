/**
 * FpsEnemyPawn - a third-person enemy run by FpsAIController and its behavior tree
 * (`assets/ai/enemy-behavior.json`). The game mode spawns them at EnemySpawnPoints from
 * `assets/prefabs/fps-enemy-pawn.prefab.json`, which holds the tinted mannequin body, the
 * animation graph, stats, the movement node and the tree.
 *
 * Online, the server runs every enemy: AI, weapon choice, damage and death. Clients see the
 * replicated weapon slot, aim pose and death; flinches, the death dissolve and the death sound
 * arrive as multicast RPCs, and shots through the weapon's own fire effects. In single player
 * the one machine is the server.
 */

import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { GameSfxUrls, playSfx, playSfxAt } from '../audio/game-audio.js';
import { ensureWeaponHandSocket } from '../player/avatar-rig.js';
import type { FpsWeapon } from '../weapons/fps-weapon.js';
import { WeaponLoadout } from '../weapons/weapon-loadout.js';
import { ENEMY } from '../const.js';
import { FpsAIController } from './fps-ai-controller.js';
import { FpsPlayerStatsNode } from '../player/fps-player-stats-node.js';

// Register the custom behavior-tree types before the tree JSON loads.
import './behavior-tree/waypoint-patrol-action.js';
import './behavior-tree/hitscan-shoot-action.js';
import './behavior-tree/is-player-in-attack-range-condition.js';

/** Locomotion, the aim upper-body layer, the pistol shoot pose and the hit react. */
export const ENEMY_ANIMCONFIG = '@project/assets/characters/config/fps-enemy.animconfig.json';
/** Embers rising off a dissolving body. */
const PHASE_OUT_VFX = '@project/assets/vfx/enemy-phase-out.vfx.json';

@ENGINE.GameClass()
export class FpsEnemyPawn extends ENGINE.DefaultCharacterPawn {
  /** Active loadout slot, chosen by the server. */
  @ENGINE.property({ replicate: true, transient: true, hidden: true, net: { netType: 'uint' } })
  public activeWeaponSlot: number = 0;

  /** Written by the server when this enemy dies; clients hide the body. */
  @ENGINE.property({ replicate: true, transient: true, hidden: true, net: { netType: 'bool' } })
  public isDead: boolean = false;

  /** Written by the server while the enemy engages, so every client shows the aim pose. */
  @ENGINE.property({ replicate: true, transient: true, hidden: true, net: { netType: 'bool' } })
  public isAiming: boolean = false;

  public loadout!: WeaponLoadout;
  public stats!: FpsPlayerStatsNode;
  /** The AI driving this enemy; null on online clients. */
  public aiController: FpsAIController | null = null;

  public static readonly onEnemyDeath = new ENGINE.Delegate<[], void>();
  /** An enemy fired (server). The mode plays the shot sound. */
  public static readonly onEnemyFire = new ENGINE.Delegate<[], void>();
  /** An enemy's hitscan shot hit a player (server). */
  public static readonly onEnemyHitPlayer = new ENGINE.Delegate<[], void>();

  private isWeaponMounted: boolean = false;
  private lastHitReactSec: number = -Infinity;
  private shootPoseTimerId: number | null = null;
  private isDying: boolean = false;
  /** The body's death material, made on first use; each enemy dissolves on its own. */
  private dissolve: ENGINE.DissolveNodeMaterialAsset | null = null;
  private dissolveLeftSec: number = 0;

  constructor() {
    super();
    // The engine plays the locomotion blend above this speed (default 2 m/s, the enemy's top speed),
    // so a walking enemy would slide in its idle pose.
    this.runSpeedThreshold = ENEMY.walkAnimSpeed;
  }

  public get weapon(): FpsWeapon {
    return this.loadout.active;
  }

  /** Enemies shoot when the target is this close; it depends on the weapon in hand. */
  public get attackRange(): number {
    return this.weapon.tuning.enemyAttackRange;
  }

  /** True once the weapon hangs off the body; the AI holds fire until then. */
  public isWeaponReady(): boolean {
    return this.isWeaponMounted;
  }

  public getBTNode(): ENGINE.BehaviorTreeNode | null {
    return this.getNode(ENGINE.BehaviorTreeNode);
  }

  /** The body's animation graph. A prefab instance finds it on its first tick, so look it up until then. */
  private animGraph(): ENGINE.AnimationStateMachineNode | null {
    return this.animationNode ?? this.getNode(ENGINE.AnimationStateMachineNode);
  }

  // ── Built from code (the prefab saves these nodes instead) ────────────────────

  public override initialize(options?: ENGINE.CharacterPawnOptions): void {
    super.initialize(options);
    this.add(ENGINE.BehaviorTreeNode.create({
      name: 'BehaviorTree',
      behaviorTreePath: '@project/assets/ai/enemy-behavior.json',
      autoStart: false,
      tickInterval: 0.1,
    }));
  }

  protected override setupAnimationNode(): ENGINE.AnimationStateMachineNode | null {
    const animationNode = ENGINE.AnimationStateMachineNode.create({ name: 'AnimationNode', configUrl: ENEMY_ANIMCONFIG });
    this.add(animationNode);
    return animationNode;
  }

  protected override createMovementNode(): ENGINE.NpcMovementNode {
    return ENGINE.NpcMovementNode.create({
      name: 'MovementNode',
      maxSpeed: ENEMY.chaseSpeed,
      pathFollowingAccuracy: 2.5,
      actorFollowingDistance: 3.0,
      stopDistance: 1.0,
    });
  }

  // ── Lifecycle ─────────────────────────────────────────────────────────────────

  /** A prefab instance skips `initialize`: bind its saved movement node, and keep its tree from starting itself. */
  public override postLoad(): void {
    super.postLoad();
    this.movementNode ??= this.getNode(ENGINE.NpcMovementNode);
    const bt = this.getBTNode();
    if (bt) bt.autoStart = false;
  }

  public override beginPlay(): boolean {
    if (!super.beginPlay()) return false;

    // Possessed by an AI controller, an enemy would otherwise pull the scene's sun toward itself.
    this.enableDirectionalLightFollowing = false;
    this.stats = FpsPlayerStatsNode.ensureOn(this, ENEMY.maxHealth);
    this.loadout = new WeaponLoadout();
    for (const weapon of this.loadout.weapons) weapon.useEnemyTuning();
    this.chooseWeapon();

    this.stats.onDamaged.add(this.onDamaged);
    this.stats.onDeath.add(this.onDeath);
    for (const weapon of this.loadout.weapons) {
      weapon.onShot.add(this.onWeaponShot);
      weapon.onAmmoChanged.add(this.onWeaponAmmoChanged);
      if (weapon instanceof ENGINE.InstantHitWeaponNode) weapon.onHit.add(this.onWeaponHit);
    }

    void this.mountWeapon();
    this.startAI();
    return true;
  }

  public override endPlay(): boolean {
    this.getBTNode()?.stopBehaviorTree();
    if (this.shootPoseTimerId !== null) {
      this.getWorld()?.timerSystem.clearTimer(this.shootPoseTimerId);
      this.shootPoseTimerId = null;
    }
    this.dissolve?.dispose();
    this.dissolve = null;
    this.stats.onDamaged.remove(this.onDamaged);
    this.stats.onDeath.remove(this.onDeath);
    for (const weapon of this.loadout.weapons) {
      weapon.onShot.remove(this.onWeaponShot);
      weapon.onAmmoChanged.remove(this.onWeaponAmmoChanged);
      if (weapon instanceof ENGINE.InstantHitWeaponNode) weapon.onHit.remove(this.onWeaponHit);
    }

    // Unpossess first, so the movement node does not ask a departing AI controller for input.
    if (this.aiController) {
      this.aiController.unpossess();
      // The world ends its own roots during World.endPlay; destroy only when leaving mid-play.
      if (this.aiController.isPlaying() && this.getWorld()?.isPlaying()) this.aiController.destroy();
      this.aiController = null;
    }
    return super.endPlay();
  }

  /** Server: possess with an FpsAIController and start the tree. A client's copy runs neither. */
  private startAI(): void {
    if (!ENGINE.NetRuntime.isServer()) return;
    this.aiController = FpsAIController.create({ name: 'AIController' });
    this.getWorld()?.add(this.aiController);
    this.aiController.possess(this);

    const bt = this.getBTNode();
    if (!bt) return;
    if (bt.rootNode) {
      bt.startBehaviorTree();
    } else {
      // The tree file is still loading: the loader starts it when it lands.
      bt.autoStart = true;
    }
  }

  // ── Weapon ────────────────────────────────────────────────────────────────────

  /** Server: a random weapon from the world's seeded stream. Client: the slot the server chose. */
  private chooseWeapon(): void {
    const world = this.getWorld();
    if (ENGINE.NetRuntime.isServer() && world) {
      this.loadout.equipRandom(world.random);
      this.activeWeaponSlot = this.loadout.activeIndex;
    } else {
      this.loadout.equip(this.activeWeaponSlot);
    }
  }

  public onRepActiveWeaponSlot(): void {
    this.loadout?.equip(this.activeWeaponSlot);
  }

  /** Put the loadout in the body's right hand once the mannequin has loaded. */
  private async mountWeapon(): Promise<void> {
    // A dedicated server poses no bones: hold the weapon at eye height so shots start there.
    const body = this.getNode(ENGINE.ModelMeshNode);
    if (ENGINE.NetRuntime.isHeadless() || !body) {
      this.attachLoadout(this.cameraPivot ?? this);
      return;
    }
    if (!body.isModelLoaded()) {
      await new Promise<void>((resolve) => {
        const onLoaded = (): void => {
          body.onMeshLoaded.remove(onLoaded);
          resolve();
        };
        body.onMeshLoaded.add(onLoaded);
      });
    }
    const socket = await ensureWeaponHandSocket(body);
    if (!this.isPlaying()) return;
    this.attachLoadout(socket ?? body);
    this.weapon.grip.whenVisualReady(() => {
      if (this.isPlaying()) void this.precompileShaders();
    });
  }

  /**
   * Build the shaders of the tinted body, the weapon in its hand and the death dissolve now, while the enemy is out
   * of view, so neither the first sight of one nor the first kill stalls a frame. Later enemies reuse them.
   */
  private async precompileShaders(): Promise<void> {
    const world = this.getWorld();
    if (!world) return;
    await world.precompileForRender(this);
    if (!this.isPlaying() || this.isDying) return;
    // At progress 0 the dissolve draws the body solid, so the brief swap does not show.
    const restore = this.setBodyMaterial(this.dissolveMaterial());
    await world.precompileForRender(this);
    if (!this.isDying) restore();
  }

  private attachLoadout(parent: THREE.Object3D): void {
    this.loadout.attachTo(parent);
    this.loadout.applyGrip(this.isAiming ? 'aim' : 'patrol');
    this.isWeaponMounted = true;
  }

  /** Server: an empty weapon with no reserve swaps for the next one. */
  private readonly onWeaponAmmoChanged = (): void => {
    const { weapon } = this;
    if (!this.hasAuthority() || weapon.getCurrentAmmo() > 0 || weapon.ammo.reserve > 0) return;
    this.loadout.equipNext();
    this.activeWeaponSlot = this.loadout.activeIndex;
  };

  /** Every machine: a shot plays the upper-body shoot pose. */
  private readonly onWeaponShot = (): void => {
    if (ENGINE.NetRuntime.isServer()) FpsEnemyPawn.onEnemyFire.invoke();
    if (!this.isAiming) return;
    const world = this.getWorld();
    const anim = this.animGraph();
    if (!world || !anim) return;
    anim.setParameter('aimShoot', true);
    if (this.shootPoseTimerId !== null) world.timerSystem.clearTimer(this.shootPoseTimerId);
    this.shootPoseTimerId = world.timerSystem.setTimeout(() => {
      this.shootPoseTimerId = null;
      anim.setParameter('aimShoot', false);
    }, ENEMY.shootPoseSec);
  };

  private readonly onWeaponHit = (hit: ENGINE.HitInfo): void => {
    if (hit.hitActor instanceof ENGINE.Pawn && hit.hitActor.isPlayerControlled()) FpsEnemyPawn.onEnemyHitPlayer.invoke();
  };

  // ── Aim pose ──────────────────────────────────────────────────────────────────

  /** Raise the weapon and show the upper-body aim layer while engaging a target. */
  public setAiming(on: boolean): void {
    if (ENGINE.NetRuntime.isServer()) this.isAiming = on;
    if (this.isWeaponMounted) this.loadout.applyGrip(on ? 'aim' : 'patrol');

    const anim = this.animGraph();
    if (!anim) return;
    const apply = (): void => {
      anim.setParameter('aim', on);
      if (!on) anim.setParameter('aimShoot', false);
      anim.setGraphEnabled('layer', on);
      anim.setGraphWeight('layer', on ? 1 : 0);
    };
    if (anim.isReady()) {
      apply();
    } else {
      void anim.waitForLoad().then(() => {
        if (this.isAiming === on) apply();
      });
    }
  }

  /** Clients: follow the server's aim pose. */
  public onRepEnemyAiming(): void {
    this.setAiming(this.isAiming);
  }

  // ── Damage and death (the server; clients follow the RPCs and isDead) ──────

  private readonly onDamaged = (_event: ENGINE.DamageEvent, dealt: number): void => {
    if (dealt <= 0 || this.stats.getIsDead()) return;
    // Spaced out, so sustained fire still leaves the enemy time to aim.
    const now = this.getWorld()?.gameTime ?? 0;
    if (now - this.lastHitReactSec < ENEMY.hitReactCooldownSec) return;
    this.lastHitReactSec = now;
    this.multicastHitReact();
  };

  private readonly onDeath = (): void => {
    this.isDead = true;
    FpsEnemyPawn.onEnemyDeath.invoke();
    this.getBTNode()?.stopBehaviorTree();
    this.aiController?.reset();
    this.multicastEnemyDied();
  };

  /** Every machine: flinch. The one-shot plays over the aim layer. */
  @ENGINE.MulticastRPC({ reliable: false })
  public multicastHitReact(): void {
    // A late flinch must not cut the death fall short.
    if (this.isDying) return;
    void this.animGraph()?.playOneShot('Hit_Chest');
  }

  /** Every machine: the death sound where it happened, and the body dissolves. */
  @ENGINE.MulticastRPC()
  public multicastEnemyDied(): void {
    this.phaseOut();
    if (ENGINE.NetRuntime.isHeadless()) return;
    if (ENGINE.NetRuntime.isStandalone()) {
      playSfx(this.getWorld(), GameSfxUrls.enemyKilled);
    } else {
      playSfxAt(this.getWorld(), GameSfxUrls.enemyKilled, this.getWorldPosition());
    }
  }

  /** Clients, late joiners included: the replicated flag can arrive before the death RPC. */
  public onRepEnemyDead(): void {
    if (this.isDead) this.phaseOut();
  }

  /**
   * A dead enemy goes passable (no collision) and still, drops its weapon from view, freezes in
   * a flinch and dissolves over `ENEMY.dissolveSec` with embers rising off it, then hides. The
   * pawn stays until the mission tears enemies down, so online spawner bookkeeping never races
   * a despawn.
   */
  private phaseOut(): void {
    if (this.isDying) return;
    this.isDying = true;
    this.setAiming(false);
    this.overridePhysicsOptions({ enabled: false }, true);
    this.getNode(ENGINE.NpcMovementNode)?.stop();
    for (const weapon of this.loadout.weapons) weapon.visible = false;

    const world = this.getWorld();
    if (!world || ENGINE.NetRuntime.isHeadless()) {
      this.setHiddenInGame(true);
      return;
    }
    void this.animGraph()?.playOneShot('Hit_Chest', true);
    this.setBodyMaterial(this.dissolveMaterial());
    this.dissolveLeftSec = ENEMY.dissolveSec;
    void world.globalParticleManager.spawnVFXFromPath(PHASE_OUT_VFX, { position: this.getWorldPosition() });
  }

  public override tickPrePhysics(deltaTime: number): void {
    super.tickPrePhysics(deltaTime);
    if (this.dissolveLeftSec <= 0) return;
    this.dissolveLeftSec = Math.max(0, this.dissolveLeftSec - deltaTime);
    this.dissolve?.setProgress(1 - this.dissolveLeftSec / ENEMY.dissolveSec);
    if (this.dissolveLeftSec === 0) this.setHiddenInGame(true);
  }

  /** The death material: the body's own colour, with a glowing edge where it eats away. */
  private dissolveMaterial(): ENGINE.DissolveNodeMaterialAsset {
    if (this.dissolve) return this.dissolve;
    const dissolve = new ENGINE.DissolveNodeMaterialAsset();
    this.getNode(ENGINE.ModelMeshNode)?.traverse((object) => {
      if (object instanceof THREE.Mesh && object.material instanceof THREE.MeshStandardMaterial) {
        dissolve.color.copy(object.material.color);
        dissolve.roughness = object.material.roughness;
      }
    });
    dissolve.edgeColor.set(ENEMY.dissolveEdgeColor);
    dissolve.loop = false;
    dissolve.rebuild();
    this.dissolve = dissolve;
    return dissolve;
  }

  /** Put `material` on every mesh of the body. Returns a function that puts the old ones back. */
  private setBodyMaterial(material: THREE.Material): () => void {
    const swapped: [THREE.Mesh, THREE.Material | THREE.Material[]][] = [];
    this.getNode(ENGINE.ModelMeshNode)?.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || object.material === material) return;
      swapped.push([object, object.material]);
      object.material = material;
    });
    return () => {
      for (const [mesh, original] of swapped) mesh.material = original;
    };
  }
}
