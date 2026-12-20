/**
 * Tuning: every number that changes how the game feels, grouped by system. Logic files
 * import these and hold no tuning literals of their own.
 */

import type { MatchSettings } from './deathmatch/deathmatch-rules.js';

/**
 * Shown in a corner of the menu and pause screens so bug reports name the build.
 * Bump it for every build you hand to players.
 */
export const BUILD_ID = 'mp-2026-12-07';

/** Developer aids: F3 behavior-tree overlay, F4 navmesh overlay, F5 god mode (single player only). */
export const DEBUG = false;

// ============================================================================
// Player
// ============================================================================
export const PLAYER = {
  walkSpeed: 8,        // m/s
  sprintSpeed: 14,     // m/s while Shift is held
  crouchSpeed: 4,      // m/s while crouched
  crouchEyeScale: 0.55, // eye height while crouched, as a share of standing eye height
  jumpHeight: 4.08,    // m at the apex
  maxHealth: 100,      // hit points at spawn
  respawnHealth: 100,  // hit points after a respawn
  adsFovDeg: 55,          // degrees of vertical field of view while aiming down sights
  adsSpeed: 8,         // how fast the view blends into and out of ADS (per second)
  damageSoundVolume: 0.7,
} as const;

// ============================================================================
// Weapons
// ============================================================================
/** Per-weapon numbers. Ranges are metres; times are seconds; spreads are degrees. */
export interface WeaponTuning {
  readonly damage: number;            // per hit (per pellet for the shotgun)
  readonly fireInterval: number;      // seconds between shots
  readonly range: number;             // hitscan reach, metres
  readonly magazine: number;          // rounds per magazine
  readonly reserveMax: number;        // rounds the reserve holds
  readonly reloadTime: number;        // seconds
  readonly hipSpreadDeg: number;      // player, from the hip
  readonly adsSpreadDeg: number;      // player, aiming down sights
  readonly enemyDamage: number;       // per hit when an enemy fires it (splash centre for the launcher)
  readonly enemyFireIntervalSec: number; // seconds between an enemy's shots
  readonly enemySpreadDeg: number;    // enemies firing it
  readonly enemyAttackRange: number;  // enemies start shooting inside this distance (metres)
  readonly enemyAimHeight: number;    // enemies aim this high on the target, as a share of character height
}

export const RIFLE: WeaponTuning = {
  damage: 25, fireInterval: 0.3, range: 5000, magazine: 30, reserveMax: 90, reloadTime: 2.2,
  hipSpreadDeg: 2, adsSpreadDeg: 0.5,
  enemyDamage: 8, enemyFireIntervalSec: 0.6, enemySpreadDeg: 1.5, enemyAttackRange: 12, enemyAimHeight: 0.15,
};

export const SHOTGUN: WeaponTuning & { readonly pellets: number } = {
  damage: 10, fireInterval: 0.85, range: 2500, magazine: 8, reserveMax: 32, reloadTime: 2.8,
  hipSpreadDeg: 8, adsSpreadDeg: 5,
  enemyDamage: 4, enemyFireIntervalSec: 1.4, enemySpreadDeg: 6, enemyAttackRange: 12, enemyAimHeight: 0.15,
  pellets: 8,
};

/** The launcher's range is how far a grenade flies before it is removed. */
export const GRENADE_LAUNCHER: WeaponTuning & {
  readonly velocity: number;      // launch speed, m/s
  readonly gravityScale: number;  // 1 = normal gravity
  readonly fuseSec: number;       // a grenade that hits nothing explodes after this long
  readonly splashRadius: number;  // metres; damage falls to 0 at the edge
  readonly splashDamage: number;  // at the centre of the blast
} = {
  damage: 0, fireInterval: 1, range: 300, magazine: 4, reserveMax: 12, reloadTime: 2.5,
  hipSpreadDeg: 0, adsSpreadDeg: 0,
  enemyDamage: 35, enemyFireIntervalSec: 2.5, enemySpreadDeg: 0, enemyAttackRange: 18, enemyAimHeight: 0.45,
  velocity: 28, gravityScale: 1.2, fuseSec: 4, splashRadius: 4.5, splashDamage: 80,
};

// ============================================================================
// Enemies
// ============================================================================
export const ENEMY = {
  maxHealth: 100,          // hit points
  sightRange: 20,          // metres an enemy can spot a player from
  chaseStopDistance: 7,    // metres; must stay below every weapon's enemyAttackRange
  hitReactCooldownSec: 0.6,   // seconds between flinches, so sustained fire still lets it aim
  shootPoseSec: 0.15,      // seconds the upper-body shoot pose shows per shot
  dissolveSec: 1.5,        // seconds a dead enemy's body takes to dissolve
  dissolveEdgeColor: 0xff6a1a, // glow along the dissolving edge
  patrolSpeed: 2,          // m/s walking between waypoints
  chaseSpeed: 5,           // m/s running after a player (the enemy prefab's movement maxSpeed matches)
  walkAnimSpeed: 0.3,      // m/s above which the walk cycle plays (the animconfig switches to the run cycle at 3.5)
  fireSoundVolume: 0.45,
  hitPlayerSoundVolume: 0.6,
} as const;

// ============================================================================
// Pickups
// ============================================================================
export const PICKUPS = {
  healthAmount: 25,  // hit points a health pack restores
  ammoAmount: 30,    // rounds an ammo box gives the active weapon
  respawnSec: 15,    // seconds before a collected pickup comes back
} as const;

// ============================================================================
// Online deathmatch
// ============================================================================
export const DEATHMATCH_SETTINGS: Readonly<MatchSettings> = {
  minPlayers: 2,       // players needed to start and keep a match
  countdownSec: 5,     // "Match starts in…" before play
  timeLimitSec: 300,   // match length (5 min)
  killLimit: 10,       // kills that win at once
  resultsSec: 10,      // results on screen before the next match
};

/** Playing the online scene alone (editor Play without clients) still runs matches. */
export const DEATHMATCH_SOLO_TEST_MIN_PLAYERS = 1;

/** Seconds without a single message from the server before the connection counts as lost. */
export const CONNECTION_LOST_AFTER_SEC = 10;
