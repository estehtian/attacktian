// Game Configuration
export const GAME_CONFIG = {
  TARGET_SECTIONS: 5,
  CAMERA_DISTANCE: 10,
  CHARACTER_SCALE: 1.5,
} as const;

// Player Movement
export const PLAYER_MOVEMENT = {
  JUMP_SPEED: 20,
  MAX_SPEED: 8,
  MAX_MID_AIR_JUMPS: 1,
  ACCELERATION_LAMBDA: 15,
  DECELERATION_LAMBDA: 10,
  MID_AIR_ACCELERATION_LAMBDA: 8,
  MID_AIR_DECELERATION_LAMBDA: 2,
} as const;

// Camera Settings
export const CAMERA_SETTINGS = {
  FOV: 60,
  NEAR: 0.1,
  FAR: 1000,
  POSITION: { x: 0, y: 3, z: 10 },
  MENU_POSITION: { x: 8, y: 6, z: 12 },
  LOOK_AT: { x: 0, y: 2, z: 0 },
} as const;

// Lighting
export const LIGHTING = {
  DIRECTIONAL_LIGHT_POSITION: { x: 5, y: 10, z: 5 },
  DIRECTIONAL_LIGHT_INTENSITY: 1,
  DIRECTIONAL_LIGHT_COLOR: 0xffffff,
} as const;

// Level Generation
export const LEVEL_CONFIG = {
  CHUNK_SIZE: 50,
  CHUNKS_AHEAD: 2,
  CHUNKS_BEHIND: 2,
  PLATFORM_HEIGHT_RANGE: { min: 1, max: 5 },
  PLATFORM_WIDTH_RANGE: { min: 3, max: 6 },
  OBSTACLE_HEIGHT_RANGE: { min: 2, max: 4 },
  CHUNK_MARGIN: 0,
  MIN_SPACING: 4,
  DEBUG_VISUALIZATION_HEIGHT: 6,
  DEBUG_VISUALIZATION_DEPTH: 4,
  DEBUG_VISUALIZATION_OPACITY: 0.3,
  DEBUG_VISUALIZATION_COLOR: 0x00ff00,
} as const;

// Pickup Configuration
export const PICKUP_CONFIG = {
  // Health pickup settings
  HEALTH_PICKUP: {
    SPAWN_CHANCE: 0.4,
    HEAL_AMOUNT: 25,
    SOUND_VOLUME: 0.6,
    SOUND_MAX_DISTANCE: 15,
    SOUND_URL: '@engine/assets/sounds/pickup.mp3',
    MODEL_URL: '@engine/assets/models/PickupNodes/SM_Pickup_Health.glb',
    SCALE: 1.5,
    HOVER_HEIGHT: 0.5, // Height above platform
    HOVER_SPEED: 2.0, // Oscillation speed
    HOVER_AMPLITUDE: 0.3, // How much it moves up and down
    ROTATION_SPEED: 2.0, // Rotation speed for coins
  },

  // Coin pickup settings
  COIN_PICKUP: {
    SPAWN_CHANCE: 0.4,
    POINT_VALUE: 10,
    SOUND_VOLUME: 0.4,
    SOUND_MAX_DISTANCE: 12,
    SOUND_URL: '@engine/assets/sounds/pickup.mp3',
    MODEL_URL: '@engine/assets/dev/models/Collectible/SM_Coin_01.glb',
    SCALE: 8,
    HOVER_HEIGHT: 1.2,
    HOVER_SPEED: 3.0,
    HOVER_AMPLITUDE: 0.2,
    ROTATION_SPEED: 2.0, // Rotation speed for coins
  },
} as const;

// UI Update Intervals
export const UI_CONFIG = {
  HUD_UPDATE_INTERVAL: 100, // ms for smooth time display
} as const;
