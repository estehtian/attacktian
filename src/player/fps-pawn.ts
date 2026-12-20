/**
 * FpsPawn - the player: a first-person character with a weapon loadout, health, sprint,
 * crouch and aim down sights. Tuning comes from `PLAYER` in `const.ts`; how the pawn is
 * seen (first person, or another player's body online) lives in {@link FpsView}.
 *
 * Online, the server runs every pawn. The engine's player controller sends fire and reload
 * (`serverFire`, `serverReload`); this pawn adds weapon switch and stance requests, and
 * sends its owner the feedback that replication does not carry: the damage flash, hit
 * markers, pickup toasts and respawns. In single player the one machine is the server.
 */

import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { GameSfxUrls, playSfx } from '../audio/game-audio.js';
import type { FpsWeapon } from '../weapons/fps-weapon.js';
import { WeaponLoadout } from '../weapons/weapon-loadout.js';
import { PLAYER } from '../const.js';
import { jumpSpeedForHeight } from './fps-movement-node.js';
import { FpsMovementNode } from './fps-movement-node.js';
import { FpsPlayerStatsNode } from './fps-player-stats-node.js';
import { FpsView } from './fps-view.js';

@ENGINE.GameClass()
export class FpsPawn extends ENGINE.DefaultCharacterPawn {
  /** Players wear their avatar (PlayerInfo.avatarId). */
  @ENGINE.property({ type: 'boolean', default: true, category: 'Avatar' })
  public override useAvatarAppearance: boolean = true;

  /** Active loadout slot, written by the server so other clients show the same weapon. */
  @ENGINE.property({ replicate: true, transient: true, hidden: true, net: { netType: 'uint', replicateTo: 'non-owner' } })
  public activeWeaponSlot: number = 0;

  public loadout!: WeaponLoadout;
  public stats!: FpsPlayerStatsNode;

  /** This pawn took damage and lived. Arg: direction of the attacker on screen, radians (0 = ahead, + = left). */
  public readonly onPlayerDamage = new ENGINE.Delegate<[number], void>();
  /** This pawn died. Arg: the lethal hit (its instigator is the killer). */
  public readonly onPlayerDeath = new ENGINE.Delegate<[ENGINE.DamageEvent], void>();
  /** One of this pawn's shots hurt something. Arg: whether it killed. */
  public readonly onHitConfirmed = new ENGINE.Delegate<[boolean], void>();

  /** A player pawn finished beginPlay. The game mode binds the HUD and respawns to it. */
  public static readonly onPlayerPawnReady = new ENGINE.Delegate<[FpsPawn], void>();
  /** The local player collected a pickup. Arg: its label, for the HUD toast. */
  public static readonly onPickupCollected = new ENGINE.Delegate<[string], void>();

  private sprinting: boolean = false;
  private crouching: boolean = false;
  private isAiming: boolean = false;
  private readonly view = new FpsView(this);

  public get weapon(): FpsWeapon {
    return this.loadout.active;
  }

  /** The first-person camera. */
  public get viewCamera(): THREE.Camera | null {
    return this.camera ?? null;
  }

  protected override getInitialCameraPositions(): { pivotPosition: THREE.Vector3; cameraPosition: THREE.Vector3 } {
    const cameraPosition = new THREE.Vector3(0, ENGINE.CHARACTER_HEIGHT * 0.4, 0);
    return { pivotPosition: cameraPosition, cameraPosition };
  }

  protected override createMovementNode(): ENGINE.CharacterMovementNode {
    return FpsMovementNode.create({
      name: 'MovementNode',
      maxSpeed: PLAYER.walkSpeed,
      jumpSpeed: jumpSpeedForHeight(PLAYER.jumpHeight),
    });
  }

  protected override setupCamera(): THREE.Camera {
    const camera = super.setupCamera();
    this.ensureLoadout(camera);
    return camera;
  }

  public override beginPlay(): boolean {
    if (!super.beginPlay()) return false;

    this.stats = FpsPlayerStatsNode.ensureOn(this, PLAYER.maxHealth);
    // A prefab spawn skips setupCamera.
    this.ensureLoadout(this.camera);
    this.view.begin();
    this.syncSpread();

    this.stats.onDamaged.add(this.onDamaged);
    this.stats.onDeath.add(this.onDeath);
    for (const weapon of this.loadout.weapons) {
      if (weapon instanceof ENGINE.InstantHitWeaponNode) weapon.onHit.add(this.onWeaponHit);
    }

    FpsPawn.onPlayerPawnReady.invoke(this);
    return true;
  }

  public override endPlay(): boolean {
    if (!super.endPlay()) return false;
    this.stats.onDamaged.remove(this.onDamaged);
    this.stats.onDeath.remove(this.onDeath);
    for (const weapon of this.loadout.weapons) {
      if (weapon instanceof ENGINE.InstantHitWeaponNode) weapon.onHit.remove(this.onWeaponHit);
    }
    this.view.end();
    return true;
  }

  public override tickPrePhysics(deltaTime: number): void {
    super.tickPrePhysics(deltaTime);
    this.view.tick(deltaTime, this.isAiming);
  }

  /** Called by the game mode once this is known to be the local player's pawn. */
  public ensureLocalView(): void {
    this.view.ensureLocal();
  }

  // ── Weapons ───────────────────────────────────────────────────────────────────

  public override fire(): boolean {
    return this.loadout.beginFire();
  }

  public override endFire(): boolean {
    return this.loadout.endFire();
  }

  public override reload(): boolean {
    return this.loadout.reload();
  }

  public equipWeaponSlot(slot: number): boolean {
    const equipped = this.loadout.equip(slot);
    if (equipped && this.isLocalAutonomousProxy()) this.serverEquipWeapon(slot);
    return equipped;
  }

  private ensureLoadout(parent: THREE.Object3D | null): void {
    if (this.loadout) return;
    this.loadout = new WeaponLoadout();
    if (parent) this.loadout.attachTo(parent);
    this.loadout.onWeaponChanged.add((_weapon, slot) => {
      if (this.hasAuthority()) this.activeWeaponSlot = slot;
      this.syncSpread();
      this.view.applyWeaponPose();
    });
  }

  private syncSpread(): void {
    const { tuning } = this.weapon;
    this.weapon.setSpread(THREE.MathUtils.degToRad(this.isAiming ? tuning.adsSpreadDeg : tuning.hipSpreadDeg));
  }

  // ── Stance ────────────────────────────────────────────────────────────────────

  public isSprinting(): boolean { return this.sprinting; }
  public isCrouching(): boolean { return this.crouching; }
  public isADS(): boolean { return this.isAiming; }

  public setSprinting(on: boolean): void {
    if (this.sprinting === on) return;
    this.sprinting = on;
    if (on) this.crouching = false;
    this.applyStance();
  }

  public setCrouching(on: boolean): void {
    if (this.crouching === on) return;
    this.crouching = on;
    this.applyStance();
  }

  public setADS(on: boolean): void {
    if (this.isAiming === on) return;
    this.isAiming = on;
    this.syncSpread();
    this.sendStance();
  }

  /** The movement node sends sprint and crouch with each move, so the server steps it at the same speed. */
  private applyStance(): void {
    const movement = this.movementNode;
    if (movement instanceof FpsMovementNode) {
      movement.shouldSprint = this.sprinting;
      movement.shouldCrouch = this.crouching;
    }
    if (this.cameraPivot) {
      const standing = ENGINE.CHARACTER_HEIGHT * 0.4;
      this.cameraPivot.position.y = this.crouching ? standing * PLAYER.crouchEyeScale : standing;
    }
    this.sendStance();
  }

  private sendStance(): void {
    if (this.isLocalAutonomousProxy()) this.serverSetStance(this.sprinting, this.crouching, this.isAiming);
  }

  private resetStance(): void {
    this.setADS(false);
    this.setCrouching(false);
    this.setSprinting(false);
  }

  // ── Health, respawn and pickups (the server) ──────────────────────────────────

  /** Server: back in play at a spawn point with full health and ammo. */
  public respawnAt(position: THREE.Vector3, rotation: THREE.Euler): void {
    this.teleport({ position: position.clone(), rotation: rotation.clone() });
    this.stats.revive(PLAYER.respawnHealth);
    this.loadout.refillAll();
    this.resetStance();
    if (this.hasRemoteOwner()) this.clientRespawned();
  }

  /** Server: show this pawn's player what they collected. The pickup plays its own sound. */
  public notifyPickupCollected(label: string): void {
    if (this.hasRemoteOwner()) {
      this.clientPickupCollected(label);
      return;
    }
    FpsPawn.onPickupCollected.invoke(label);
  }

  private readonly onDamaged = (event: ENGINE.DamageEvent, dealt: number): void => {
    // A lethal hit plays the death sound instead (onDeath).
    if (dealt <= 0 || this.stats.getIsDead()) return;
    const from = event.instigator?.getWorldPosition(new THREE.Vector3()) ?? event.hitLocation ?? this.getWorldPosition();
    if (this.hasRemoteOwner()) {
      this.clientTookDamage(from);
    } else {
      this.playDamageFeedback(from);
    }
  };

  /** Runs on the server and, from the replicated health, on every client. */
  private readonly onDeath = (event: ENGINE.DamageEvent): void => {
    playSfx(this.getWorld(), GameSfxUrls.playerKilled);
    this.onPlayerDeath.invoke(event);
  };

  /** Server: one of this pawn's hitscan shots landed. */
  private readonly onWeaponHit = (hit: ENGINE.HitInfo): void => {
    if (hit.damageDealt <= 0) return;
    const isKill = hit.hitActor?.getNode(ENGINE.CharacterStatsNode)?.getIsDead() === true;
    if (this.hasRemoteOwner()) {
      this.clientHitConfirmed(isKill);
    } else {
      this.onHitConfirmed.invoke(isKill);
    }
  };

  private playDamageFeedback(from: THREE.Vector3): void {
    playSfx(this.getWorld(), GameSfxUrls.playerDamage, PLAYER.damageSoundVolume);
    this.onPlayerDamage.invoke(this.screenAngleTo(from));
  }

  /** Direction of `worldPos` on screen: 0 = straight ahead, positive = to the left (radians). */
  private screenAngleTo(worldPos: THREE.Vector3): number {
    const camera = this.camera;
    if (!camera) return 0;
    const forward = camera.getWorldDirection(new THREE.Vector3()).setY(0);
    const toward = worldPos.clone().sub(this.getWorldPosition()).setY(0);
    if (forward.lengthSq() < 1e-6 || toward.lengthSq() < 1e-6) return 0;
    forward.normalize();
    const left = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), forward);
    return Math.atan2(toward.dot(left), toward.dot(forward));
  }

  // ── Network ───────────────────────────────────────────────────────────────────
  // Owner → server requests (@ServerRPC) and server → owner feedback (@ClientRPC).
  // In single player none are sent.

  /** True on the dedicated server for a pawn a remote client controls. */
  private hasRemoteOwner(): boolean {
    return ENGINE.NetRuntime.isDedicatedServer() && this.netOwningClientId !== 0;
  }

  @ENGINE.ServerRPC({ params: [{ netType: 'uint' }] })
  public serverEquipWeapon(slot: number): void {
    this.loadout.equip(slot);
  }

  /** Sprint and crouch change move speed, so the server applies them too; ADS changes spread. */
  @ENGINE.ServerRPC()
  public serverSetStance(sprinting: boolean, crouching: boolean, ads: boolean): void {
    this.setSprinting(sprinting);
    this.setCrouching(crouching);
    this.setADS(ads);
  }

  /** Owner: the server's copy took damage. Health itself arrives through replication. */
  @ENGINE.ClientRPC({ params: [{ netType: 'vector3', quantization: { mode: 'scale', scale: 10 } }] })
  public clientTookDamage(from: THREE.Vector3): void {
    this.playDamageFeedback(from);
  }

  @ENGINE.ClientRPC({ params: [{ netType: 'bool' }] })
  public clientHitConfirmed(isKill: boolean): void {
    this.onHitConfirmed.invoke(isKill);
  }

  /** Owner: drop sprint, crouch and ADS, as the server did. */
  @ENGINE.ClientRPC()
  public clientRespawned(): void {
    this.resetStance();
  }

  @ENGINE.ClientRPC()
  public clientPickupCollected(label: string): void {
    FpsPawn.onPickupCollected.invoke(label);
  }

  /** Other clients: follow the shooter's weapon switch. */
  public onRepActiveWeaponSlot(): void {
    this.loadout.equip(this.activeWeaponSlot);
  }
}
