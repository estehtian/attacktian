/**
 * Magazine-and-reserve ammo for the loadout weapons.
 *
 * The engine weapon keeps the loaded magazine (`currentAmmo`) and reloads from an endless
 * supply. Loadout weapons also carry a capped reserve that reloads draw from and ammo
 * pickups refill. The arithmetic is pure so tests can check it; {@link LoadoutAmmo} holds
 * one weapon's reserve and its reload timer, and talks to the weapon through {@link AmmoHost}
 * because the engine keeps the magazine count protected.
 */

import type * as ENGINE from '@gnsx/genesys.js';

/** Rounds that fit when `amount` goes into a pool holding `current` of `max` (0 when it is full). */
export function grantInto(current: number, max: number, amount: number): number {
  if (amount <= 0 || max <= 0) return 0;
  return Math.max(0, Math.min(current + amount, max) - current);
}

/** Rounds a finished reload moves from the reserve into the magazine. */
export function reloadDraw(loaded: number, capacity: number, reserve: number): number {
  return Math.max(0, Math.min(capacity - loaded, reserve));
}

/** Whether a reload can start: not already reloading, room in the magazine and rounds in reserve. */
export function canStartReload(loaded: number, capacity: number, reserve: number, reloading: boolean): boolean {
  return !reloading && capacity > 0 && loaded < capacity && reserve > 0;
}

/**
 * How an ammo pickup's rounds are given: into the reserve while it has room, else into the
 * magazine. A pickup never splits one grant across both.
 */
export function pickupGrant(
  amount: number,
  ammo: { loaded: number; capacity: number; reserve: number; reserveMax: number },
): { toReserve: number; toMagazine: number } {
  const toReserve = grantInto(ammo.reserve, ammo.reserveMax, amount);
  if (toReserve > 0) return { toReserve, toMagazine: 0 };
  return { toReserve: 0, toMagazine: grantInto(ammo.loaded, ammo.capacity, amount) };
}

/** What {@link LoadoutAmmo} reads and writes on its weapon. */
export interface AmmoHost {
  getWorld(): ENGINE.World | null;
  /** Rounds in the magazine (the engine's protected `currentAmmo`). */
  loaded(): number;
  setLoaded(rounds: number): void;
  capacity(): number;
  reserveMax(): number;
  reloadTime(): number;
  /** Set the engine's reloading flag. On start, also play the reload sound, animation and `onReloadStarted`. */
  setReloading(reloading: boolean, completed: boolean): void;
  /** The counts changed: sync them to the owning client and tell the HUD. */
  changed(): void;
}

/** One weapon's reserve and reload timer. Runs where the weapon is simulated (the server online). */
export class LoadoutAmmo {
  /** Rounds in reserve. On the owning client, the server's count. */
  public reserve: number = 0;

  private reloadTimerId: number | null = null;
  /** Bumped on cancel, so a timer that already fired cannot complete a cancelled reload. */
  private reloadGeneration: number = 0;

  constructor(private readonly host: AmmoHost) {}

  public isReserveFull(): boolean {
    return this.reserve >= this.host.reserveMax();
  }

  public isMagazineFull(): boolean {
    return this.host.capacity() <= 0 || this.host.loaded() >= this.host.capacity();
  }

  public canReload(reloading: boolean): boolean {
    return canStartReload(this.host.loaded(), this.host.capacity(), this.reserve, reloading);
  }

  /** Add up to `amount` rounds to the reserve. @returns The rounds added. */
  public addReserve(amount: number): number {
    const added = grantInto(this.reserve, this.host.reserveMax(), amount);
    if (added > 0) {
      this.reserve += added;
      this.host.changed();
    }
    return added;
  }

  /** Add up to `amount` rounds straight into the magazine. @returns The rounds added. */
  public addMagazine(amount: number): number {
    const added = grantInto(this.host.loaded(), this.host.capacity(), amount);
    if (added > 0) {
      this.host.setLoaded(this.host.loaded() + added);
      this.host.changed();
    }
    return added;
  }

  /** Start the reload timer; when it ends, rounds move from the reserve into the magazine. */
  public startReload(): void {
    const world = this.host.getWorld();
    if (!world) return;
    this.cancelReload();
    this.host.setReloading(true, false);
    const generation = this.reloadGeneration;
    this.reloadTimerId = world.timerSystem.setTimeout(() => {
      this.reloadTimerId = null;
      if (generation !== this.reloadGeneration) return;
      const drawn = reloadDraw(this.host.loaded(), this.host.capacity(), this.reserve);
      this.host.setLoaded(this.host.loaded() + drawn);
      this.reserve -= drawn;
      this.host.setReloading(false, true);
      this.host.changed();
    }, this.host.reloadTime());
  }

  /** Stop a reload in progress without moving any rounds. */
  public cancelReload(): void {
    this.reloadGeneration++;
    if (this.reloadTimerId === null) return;
    this.host.getWorld()?.timerSystem.clearTimer(this.reloadTimerId);
    this.reloadTimerId = null;
  }

  /** Full magazine and reserve, no reload (respawn and Retry). */
  public refill(): void {
    this.cancelReload();
    this.host.setReloading(false, false);
    this.host.setLoaded(this.host.capacity());
    this.reserve = this.host.reserveMax();
    this.host.changed();
  }
}
