/**
 * The loadout weapon contract (rifle, shotgun, grenade launcher): an engine weapon plus a
 * reserve, a grip and the events the HUD and the enemies listen to.
 *
 * Online, a weapon fires only on the server: the player controller sends `serverFire`, the
 * server's pawn fires, and the engine multicasts the fire sound and recoil (and, for the
 * launcher, a cosmetic grenade) to every client. Ammo reaches the owning client through
 * the engine's `netAmmo` and the weapon's `netReserveAmmo`.
 */

import type * as ENGINE from '@gnsx/genesys.js';

import type { WeaponTuning } from '../const.js';
import type { LoadoutAmmo } from './weapon-ammo.js';
import type { WeaponGrip } from './weapon-grip.js';

export type { FpsWeaponGripMode, FpsWeaponHandGrip } from './weapon-grip.js';

export interface FpsWeapon extends ENGINE.BaseWeaponNode {
  /** Name on the ammo counter. */
  readonly displayName: string;
  readonly tuning: WeaponTuning;
  readonly ammo: LoadoutAmmo;
  readonly grip: WeaponGrip;
  /**
   * A shot left the weapon. Raised where it fired (the server, or single player) and on each
   * client the engine sends the fire effects to, so the HUD and enemy poses work online.
   */
  readonly onShot: ENGINE.Delegate<[], void>;
  /** The magazine or reserve changed. Args: rounds loaded, magazine size. */
  readonly onAmmoChanged: ENGINE.Delegate<[number, number], void>;
  /** Spread of the next shots, in radians. */
  setSpread(radians: number): void;
  /** Switch to the tuning's enemy damage and fire rate (an enemy's loadout calls this once). */
  useEnemyTuning(): void;
}
