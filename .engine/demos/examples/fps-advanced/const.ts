import * as ENGINE from '@gnsx/genesys.js';

// Camera Settings
export const CAMERA_SETTINGS = {
  NEAR: 0.1,
  FAR: 1000,
  MENU_POSITION: { x: 12, y: 8, z: 12 },
  MENU_FOV: 60,
} as const;

// Individual Weapon Configurations
export const SMG_CONFIG = {
  MODEL_PATH: '@engine/assets/dev/models/Weapons/Rifle.glb',
  FIRE_SOUND_URL: '@engine/assets/sounds/game-gun-short.mp3',
  FIRE_INTERVAL: 0.15, // seconds between shots
  IS_SINGLE_FIRE: false,
  MODEL_TRANSFORM: {
    position: { x: 0.1, y: -0.1, z: -0.25 },
    rotation: { x: 0, y: -90, z: 0 }, // degrees
    scale: { x: 1, y: 1, z: 1 },
  },
  PROJECTILE_SPAWN_OFFSET: { x: 0.8, y: -0.6, z: -2 },
  CROSSHAIR_STYLE: 'dot' as const,
  PROJECTILE: {
    velocity: 100,
    range: 500,
    projectileLifespan: 3,
    damageDealt: 20,
    geometry: { type: 'sphere', radius: 0.1 },
  },
  RECOIL: {
    weaponRecoilDistance: 0.05,
    weaponRecoilDuration: 0.05,
    weaponRecoilRotation: 0,
  },
  AMMO_CAPACITY: 30,
  RELOAD_TIME: 2.5, // seconds
} as const;

export const SNIPER_RIFLE_CONFIG = {
  MODEL_PATH: '@engine/assets/dev/models/Weapons/Sniper.glb',
  FIRE_SOUND_URL: '@engine/assets/sounds/game-gun-short.mp3',
  FIRE_INTERVAL: 1.5, // seconds between shots
  IS_SINGLE_FIRE: true,
  MODEL_TRANSFORM: {
    position: { x: 0.1, y: -0.1, z: -0.25 },
    rotation: { x: 0, y: -90, z: 0 }, // degrees
    scale: { x: 1, y: 1, z: 1 },
  },
  FIRE_SPAWN_OFFSET: { x: 0.8, y: -0.6, z: -2 },
  CROSSHAIR_STYLE: 'sniper' as const,
  DAMAGE: 75,
  RANGE: 1000,
  SPREAD: 0.005, // very small spread for precision
  RECOIL: {
    weaponRecoilDistance: 0.15,
    weaponRecoilDuration: 0.2,
    weaponRecoilRotation: 0.08,
  },
  AMMO_CAPACITY: 10,
  RELOAD_TIME: 3.0, // seconds
} as const;

export const SHOTGUN_CONFIG = {
  MODEL_PATH: '@engine/assets/dev/models/Weapons/Shotgun.glb',
  FIRE_SOUND_URL: '@engine/assets/sounds/game-gun-short.mp3',
  FIRE_INTERVAL: 0.8, // seconds between shots
  IS_SINGLE_FIRE: true,
  MODEL_TRANSFORM: {
    position: { x: 0.1, y: -0.1, z: -0.25 },
    rotation: { x: 0, y: -90, z: 0 }, // degrees
    scale: { x: 1, y: 1, z: 1 },
  },
  PROJECTILE_SPAWN_OFFSET: { x: 0.8, y: -0.6, z: -2 },
  CROSSHAIR_STYLE: 'circle' as const,
  PROJECTILE: {
    velocity: 80,
    range: 300,
    projectileLifespan: 2,
    damageDealt: 35, // high damage per projectile
    geometry: { type: 'sphere', radius: 0.15 },
  },
  RECOIL: {
    weaponRecoilDistance: 0.1,
    weaponRecoilDuration: 0.1,
    weaponRecoilRotation: 0.05,
  },
  AMMO_CAPACITY: 8,
  RELOAD_TIME: 3.0, // seconds
} as const;

// Enemy Settings
export const ENEMY_CONFIG = {
  HEALTH: 100,
  SPEED: 2,
  DAMAGE: 20,
  ATTACK_RANGE: 3,
  DETECTION_RANGE: 15,
} as const;

// Lighting
export const LIGHTING = {
  DIRECTIONAL_LIGHT_POSITION: { x: 10, y: 20, z: 10 },
  DIRECTIONAL_LIGHT_INTENSITY: 1.5,
  DIRECTIONAL_LIGHT_COLOR: 0xffffff,
} as const;

// UI Settings
export const UI_CONFIG = {
  CROSSHAIR_SIZE_ASSAULT_RIFLE: 30,
  CROSSHAIR_SIZE_SMG: 10,
  CROSSHAIR_SIZE_SNIPER: 30,
  AMMO_UPDATE_INTERVAL: 100, // ms
  HEALTH_UPDATE_INTERVAL: 100, // ms
  COMPASS_UPDATE_INTERVAL: 50, // ms
} as const;

// Game Settings
export const GAME_CONFIG = {
  ENEMY_COUNT: 5,
  ENEMY_MODEL_URL: ENGINE.DEFAULT_CHARACTER_MODEL_URL,
  ENEMY_MAX_HEALTH: 100,
  END_MATCH_DELAY: 2, // seconds
} as const;