import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { VRProjectileNode } from './VRProjectileNode.js';

/**
 * VR Rifle Node that can be attached to hands and fired
 */
export class VRRifleNode extends ENGINE.PrimitiveNode {
  constructor() {
    super();
    this.isRoot = true;
  }

  @ENGINE.property({ hidden: true })
  private audioNode!: ENGINE.SoundNode;

  @ENGINE.property({ hidden: true })
  private muzzleFlashLight!: ENGINE.PointLightNode;

  private fireCount = 0;
  private lastFireTime = 0;

  @ENGINE.property({ hidden: true })
  private meshNode!: ENGINE.ModelMeshNode;

  public override initialize(options?: ENGINE.PrimitiveNodeOptions): void {
    super.initialize({
      ...options,
      physicsOptions: {
        enabled: true,
        motionType: ENGINE.PhysicsMotionType.KinematicPositionBased,
        collisionMeshType: ENGINE.CollisionMeshType.BoundingBox,
        ...options?.physicsOptions,
      },
      children: [ENGINE.ModelMeshNode.create({
        name: 'RifleMesh',
        modelUrl: '@engine/assets/dev/models/Weapons/Rifle.glb',
        physicsOptions: {
          enabled: true,
          contributeToParentCollider: true,
        }
      })],
    });

    this.meshNode = this.getNode(ENGINE.ModelMeshNode)!;

    // Add audio node for gunshot sound
    const gunshotSound = new ENGINE.SoundResource();
    gunshotSound.name = 'gunshot';
    gunshotSound.audioPath = '@engine/assets/sounds/game-gun-short.mp3';
    gunshotSound.volume = 0.7;
    this.audioNode = ENGINE.SoundNode.create({
      name: 'GunshotSound',
      sounds: [gunshotSound],
      loop: false,
      positional: true
    });
    this.meshNode.add(this.audioNode);

    // Create muzzle flash light (disabled by default)
    this.muzzleFlashLight = ENGINE.PointLightNode.create({
      name: 'MuzzleFlash',
      color: new THREE.Color(0xffaa44),
      intensity: 2,
      distance: 5,
      position: new THREE.Vector3(0, 0, -0.4),
      visible: false
    });
    this.meshNode.add(this.muzzleFlashLight);

    const grabbable = ENGINE.VRGrabbableNode.create({
      name: 'Grabbable',
      vrAttachmentInputType: 'grip',
      offsetPosition: new THREE.Vector3(0, 0, 0),
      offsetRotation: new THREE.Euler(0, Math.PI / 2, 0),
      attachmentMode: 'hand',
      hideController: true
    });
    this.meshNode.add(grabbable);
  }

  public override beginPlay(): boolean {
    if (!super.beginPlay()) {
      return false;
    }
    this.getNode(ENGINE.VRGrabbableNode)?.onVRInput.add(this.handleVRInput.bind(this));

    return true;
  }

  // ===== VR Input Handling =====
  // VR input is now handled through VRPawn when this node is attached
  public handleVRInput(hand: 'left' | 'right', buttonIndex: ENGINE.XRButton | ENGINE.XRAxis, pressed: boolean, value: number): boolean {
    // Trigger button (index 0) fires the gun when pressed
    if (pressed && buttonIndex === ENGINE.XRButton.Trigger) {
      this.fire(hand);
      return true; // Consume the input
    }

    return false; // Let other systems handle it
  }

  private fire(hand: 'left' | 'right'): void {
    const currentTime = Date.now();

    // Rate limiting
    if (currentTime - this.lastFireTime < 200) {
      return;
    }
    this.lastFireTime = currentTime;
    this.fireCount++;

    console.log(`[VRRifle] BANG! (${this.fireCount} shots fired)`);

    // Play gunshot sound
    this.audioNode.play('gunshot');

    // Muzzle flash effect
    this.showMuzzleFlash();

    // Create and fire projectile
    this.createProjectile(hand);
  }

  private showMuzzleFlash(): void {
    if (this.muzzleFlashLight) {
      this.muzzleFlashLight.visible = true;

      // Disable after brief flash
      setTimeout(() => {
        if (this.muzzleFlashLight) {
          this.muzzleFlashLight.visible = false;
        }
      }, 50);
    }
  }

  private createProjectile(hand: 'left' | 'right'): void {
    const world = this.getWorld();
    if (!world) return;

    // Get controller position and direction using VRPawn convenience method
    const vrPawn = world.getNodes(ENGINE.SceneNode).find(n => n.constructor.name === 'VRPawn') as ENGINE.VRPawn;
    if (!vrPawn) return;

    const rayPose = vrPawn.getTargetRayPose(hand);
    if (!rayPose) return;

    const controllerPosition = rayPose.origin;
    const rifleForward = rayPose.direction;

    // Offset muzzle position slightly forward from controller
    const muzzleOffset = rifleForward.clone().multiplyScalar(0.5);
    const muzzlePosition = controllerPosition.clone().add(muzzleOffset);

    // Create projectile
    const projectile = VRProjectileNode.create({
      startPosition: muzzlePosition,
      direction: rifleForward,
      speed: 5000,
      lifetime: 2000
    });

    world.add(projectile);
  }
}
