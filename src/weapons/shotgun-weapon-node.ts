/**
 * ShotgunWeaponNode - a hitscan cone of pellets. The rifle with `SHOTGUN` tuning, its own mesh
 * and its own grips; the engine fires `pelletCount` pellets per shot.
 */

import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

import { SHOTGUN, type WeaponTuning } from '../const.js';
import { DefaultWeaponNode } from './default-weapon-node.js';
import { HAND_AIM_ROTATION, HAND_PATROL_ROTATION, type WeaponGripConfig } from './weapon-grip.js';

const SHOTGUN_GRIP: WeaponGripConfig = {
  aim: { position: new THREE.Vector3(0.003, 0.046, 0.033), rotation: HAND_AIM_ROTATION },
  patrol: { position: new THREE.Vector3(0.002, 0.022, 0.052), rotation: HAND_PATROL_ROTATION },
  // The mesh is authored the other way round from the rifle's, so the first-person hand point
  // mirrors and the mesh turns 180° in the hand.
  fpHand: new THREE.Vector3(-0.146, -0.1, 0.044),
  handMeshRotation: new THREE.Euler(0, Math.PI, 0),
};

@ENGINE.GameClass()
export class ShotgunWeaponNode extends DefaultWeaponNode {
  public override readonly displayName: string = 'SHOTGUN';

  public override get tuning(): WeaponTuning {
    return SHOTGUN;
  }

  constructor() {
    super();

    this.isSingleFire = true;
    this.pelletCount = SHOTGUN.pellets;

    this.modelPath = '@engine/assets/models/Weapons/SM_ShotGun_01.glb';
    this.modelTransform = {
      position: new THREE.Vector3(0.1, -0.1, -0.25),
      rotation: new THREE.Euler(0, THREE.MathUtils.degToRad(90), 0),
    };
    this.recoilOptions = {
      weaponRecoilDistance: 0.12,
      weaponRecoilDuration: 0.12,
      weaponRecoilRotation: 0.04,
    };
  }

  protected override gripConfig(): WeaponGripConfig {
    return SHOTGUN_GRIP;
  }
}
