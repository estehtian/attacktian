/**
 * WeaponLoadout - the weapons a player or enemy carries, one shown at a time.
 *
 * To add a weapon, add a row to {@link LOADOUT}: the number keys and the HUD follow the
 * list. Online, the server picks the active slot and the pawn replicates it.
 */

import * as ENGINE from '@gnsx/genesys.js';
import type * as THREE from 'three';

import { DefaultWeaponNode } from './default-weapon-node.js';
import type { FpsWeapon, FpsWeaponGripMode } from './fps-weapon.js';
import { GrenadeLauncherWeaponNode } from './grenade-launcher-weapon-node.js';
import { ShotgunWeaponNode } from './shotgun-weapon-node.js';

/** Slot order. Node names are stable: saved data and netlab look weapons up by them. */
export const LOADOUT: readonly { readonly name: string; create(name: string): FpsWeapon }[] = [
  { name: 'Rifle', create: (name) => DefaultWeaponNode.create({ name }) },
  { name: 'Shotgun', create: (name) => ShotgunWeaponNode.create({ name }) },
  { name: 'GrenadeLauncher', create: (name) => GrenadeLauncherWeaponNode.create({ name }) },
];

export class WeaponLoadout {
  public readonly onWeaponChanged = new ENGINE.Delegate<[FpsWeapon, number], void>();

  public readonly weapons: readonly FpsWeapon[];
  private activeSlot: number = 0;
  /** Players stay in firstPerson; enemies switch between patrol and aim. */
  private gripMode: FpsWeaponGripMode = 'firstPerson';

  constructor() {
    this.weapons = LOADOUT.map((entry) => entry.create(entry.name));
    this.equip(0, true);
  }

  public get activeIndex(): number {
    return this.activeSlot;
  }

  public get active(): FpsWeapon {
    return this.weapons[this.activeSlot]!;
  }

  /** Parent every weapon under a camera or a hand socket. */
  public attachTo(parent: THREE.Object3D): void {
    for (const weapon of this.weapons) parent.add(weapon);
  }

  public detachFromParent(): void {
    for (const weapon of this.weapons) weapon.parent?.remove(weapon);
  }

  /** Show slot `index` and hide the rest. `silent` skips `onWeaponChanged`. */
  public equip(index: number, silent: boolean = false): boolean {
    if (index < 0 || index >= this.weapons.length) return false;
    if (!silent && index === this.activeSlot) return true;

    // Stop the old weapon's auto-fire before it is hidden.
    if (index !== this.activeSlot) this.active.endFire();
    this.weapons.forEach((weapon, i) => { weapon.visible = i === index; });
    this.activeSlot = index;
    this.active.grip.apply(this.gripMode);

    if (!silent) this.onWeaponChanged.invoke(this.active, this.activeSlot);
    return true;
  }

  public equipNext(): void {
    this.equip((this.activeSlot + 1) % this.weapons.length);
  }

  /** Equip a random slot from the world's seeded stream, so a seeded world picks the same weapon. */
  public equipRandom(random: { int(min: number, max: number): number }): void {
    this.equip(random.int(0, this.weapons.length - 1));
  }

  public applyGrip(mode: FpsWeaponGripMode): void {
    this.gripMode = mode;
    this.active.grip.apply(mode);
  }

  /** Full magazines and reserves (respawn and Retry). */
  public refillAll(): void {
    for (const weapon of this.weapons) weapon.ammo.refill();
  }

  public beginFire(): boolean {
    return this.active.beginFire();
  }

  public endFire(): boolean {
    return this.active.endFire();
  }

  public reload(): boolean {
    return this.active.reload();
  }
}
