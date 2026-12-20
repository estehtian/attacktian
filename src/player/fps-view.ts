/**
 * How a player pawn is seen.
 *
 * The local player looks through the pawn's camera: the body is hidden, the weapons hang
 * off the camera with first-person arms, and aiming down sights narrows the view. Online,
 * every other player's pawn is seen from outside: body shown, weapon in the right hand.
 */

import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { ensureWeaponHandSocket, getComposedHostMesh } from './avatar-rig.js';
import { PLAYER } from '../const.js';
import { FirstPersonArmsNode } from './first-person-arms-node.js';
import type { FpsPawn } from './fps-pawn.js';

const HIP_WEAPON_POS = new THREE.Vector3(0.1, -0.1, -0.25);
const ADS_WEAPON_POS = new THREE.Vector3(0, -0.07, -0.35);

export class FpsView {
  /** Online client: this is another player's pawn. */
  private isRemote: boolean = false;
  /** 0 at the hip, 1 fully aimed down sights. */
  private adsBlend: number = 0;
  private readonly defaultFov: number = ENGINE.CAMERA_FOV;

  private arms: FirstPersonArmsNode | null = null;
  private armsAppearance: ENGINE.AvatarAppearanceNode | null = null;
  private readonly onBodyComposedForArms = (_node: ENGINE.AvatarAppearanceNode, handle: ENGINE.ComposedAvatarHandle): void => {
    void this.arms?.buildFromLook(handle.description);
  };
  private readonly onRemoteBodyComposed = (): void => {
    void this.carryWeaponInHand();
  };

  constructor(private readonly pawn: FpsPawn) {}

  /** At beginPlay: online clients show other players from outside. */
  public begin(): void {
    if (ENGINE.NetRuntime.isClient() && !this.pawn.isOwnedByLocalClient()) {
      this.showAsRemotePlayer();
      return;
    }
    this.hideBody();
    this.applyWeaponPose();
    if (!ENGINE.NetRuntime.isHeadless()) this.setupArms();
  }

  /** Online, ownership can arrive after beginPlay: switch back to the first-person view. */
  public ensureLocal(): void {
    if (this.isRemote) {
      this.isRemote = false;
      this.pawn.getAppearance()?.onComposed.remove(this.onRemoteBodyComposed);
      this.hideBody();
      const { loadout, viewCamera: camera } = this.pawn;
      if (camera) {
        loadout.detachFromParent();
        loadout.attachTo(camera);
        loadout.applyGrip('firstPerson');
        loadout.equip(loadout.activeIndex, true);
        this.applyWeaponPose();
      }
    }
    if (!ENGINE.NetRuntime.isHeadless()) this.setupArms();
  }

  public end(): void {
    this.pawn.getAppearance()?.onComposed.remove(this.onRemoteBodyComposed);
    this.armsAppearance?.onComposed.remove(this.onBodyComposedForArms);
    this.armsAppearance = null;

    const arms = this.arms;
    this.arms = null;
    // World roots end themselves during World.endPlay; destroy only when leaving mid-play.
    if (arms?.isPlaying() && this.pawn.getWorld()?.isPlaying()) arms.destroy();
  }

  /** Blend toward the aimed or hip view. */
  public tick(deltaTime: number, aiming: boolean): void {
    const target = aiming ? 1 : 0;
    if (this.adsBlend === target) return;
    this.adsBlend = THREE.MathUtils.lerp(this.adsBlend, target, Math.min(1, deltaTime * PLAYER.adsSpeed));
    if (Math.abs(target - this.adsBlend) < 0.001) this.adsBlend = target;
    this.applyWeaponPose();
  }

  /** Field of view and, for a camera-held weapon, its hip or ADS offset. */
  public applyWeaponPose(): void {
    const camera = this.pawn.viewCamera;
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    camera.fov = THREE.MathUtils.lerp(this.defaultFov, PLAYER.adsFovDeg, this.adsBlend);
    camera.updateProjectionMatrix();
    if (!this.isRemote) this.pawn.weapon.position.lerpVectors(HIP_WEAPON_POS, ADS_WEAPON_POS, this.adsBlend);
  }

  /** The camera sits inside the body, so the local player's body is never drawn. */
  private hideBody(): void {
    const appearance = this.pawn.getAppearance();
    if (appearance) appearance.visible = false;
  }

  private showAsRemotePlayer(): void {
    this.isRemote = true;
    const appearance = this.pawn.getAppearance();
    if (!appearance) return;
    appearance.visible = true;
    // Skinned bounds go stale under animation; keep the body from being culled up close.
    appearance.traverse((obj) => { obj.frustumCulled = false; });
    appearance.onComposed.add(this.onRemoteBodyComposed);
    if (appearance.getComposedHandle()) void this.carryWeaponInHand();
  }

  /** Move the loadout from the camera to the composed body's right hand. */
  private async carryWeaponInHand(): Promise<void> {
    const appearance = this.pawn.getAppearance();
    const body = appearance && (getComposedHostMesh(appearance) ?? appearance.getNode(ENGINE.ModelMeshNode));
    if (!(body instanceof ENGINE.ModelMeshNode)) return;

    const socket = await ensureWeaponHandSocket(body);
    if (!this.isRemote || !this.pawn.isPlaying()) return;
    const { loadout } = this.pawn;
    loadout.attachTo(socket ?? body);
    loadout.applyGrip('patrol');
    loadout.equip(loadout.activeIndex, true);
  }

  /** Viewmodel arms built from the pawn's own look, rebuilt whenever the body recomposes. */
  private setupArms(): void {
    if (this.arms) return;
    const world = this.pawn.getWorld();
    const appearance = this.pawn.getAppearance();
    const camera = this.pawn.viewCamera;
    if (!world || !appearance || !camera) return;

    const arms = FirstPersonArmsNode.create({ name: 'FirstPersonArms' });
    arms.setTransient(true);
    world.add(arms);
    arms.followCamera(camera);
    arms.holdGripOf(() => this.pawn.weapon.grip.handGrip());
    this.arms = arms;

    appearance.onComposed.add(this.onBodyComposedForArms);
    this.armsAppearance = appearance;
    const composed = appearance.getComposedHandle();
    if (composed) void arms.buildFromLook(composed.description);
  }
}
