/**
 * Game audio: the sound effect catalog, the play helpers, the Options bus volumes and the
 * looping music bed. Swap clips by editing GameSfxUrls or MUSIC_BED_URL, or override
 * AudioPath props on placeables and prefabs.
 */

import * as ENGINE from '@gnsx/genesys.js';
import type * as THREE from 'three';

/** Default engine sample paths (placeholders — replace with @project assets as needed). */
export const GameSfxUrls = {
  uiClick: '@engine/assets/sounds/laser.mp3',
  uiHover: '@engine/assets/sounds/laser.mp3',
  pickup: '@engine/assets/sounds/pickup.mp3',
  exitTriggered: '@engine/assets/sounds/explosion.mp3',
  enemyKilled: '@engine/assets/sounds/explosion.mp3',
  playerKilled: '@engine/assets/sounds/explosion.mp3',
  playerDamage: '@engine/assets/sounds/laser.mp3',
  enemyFire: '@engine/assets/sounds/laser.mp3',
  enemyHitPlayer: '@engine/assets/sounds/laser.mp3',
  grenadeExplode: '@engine/assets/sounds/explosion.mp3',
} as const;

/** Optional world for UI code that has no actor `getWorld()`. Set from GameStateManager. */
let _sfxWorld: ENGINE.World | null = null;
let _musicVolume = 1;
let _effectsVolume = 1;

export function setSfxWorld(world: ENGINE.World | null): void {
  _sfxWorld = world;
  applyBusVolumes();
}

/** Volume of the Music bus (the music bed), 0–1. */
export function setMusicVolume(volume: number): void {
  _musicVolume = Math.max(0, Math.min(1, volume));
  applyBusVolumes();
}

/** Volume of the SFX bus (weapons, pickups, UI, hits, deaths), 0–1. */
export function setEffectsVolume(volume: number): void {
  _effectsVolume = Math.max(0, Math.min(1, volume));
  applyBusVolumes();
}

/** Apply the Options volumes to the engine buses (they may only exist after the first sound). */
function applyBusVolumes(): void {
  const audio = _sfxWorld?.globalAudioManager;
  if (!audio) return;
  try {
    audio.getBus('Music')?.setVolume(_musicVolume);
    audio.getBus('SFX')?.setVolume(_effectsVolume);
  } catch {
    // Audio not initialised yet (headless, or before the first sound): applied on the next play.
  }
}

export function playSfx(
  world: ENGINE.World | null | undefined,
  url: string,
  volume = 1,
): void {
  const w = world ?? _sfxWorld;
  if (!url || !w?.globalAudioManager) return;
  // Buses may initialize on first play — re-apply the saved volumes.
  applyBusVolumes();
  void w.globalAudioManager.playGlobalSound(url, { volume, bus: 'SFX' });
}

/** Distance (m) at which a positional SFX fades to silence. */
const POSITIONAL_SFX_MAX_DISTANCE = 60;

/**
 * Play `url` at a world position (linear falloff to {@link POSITIONAL_SFX_MAX_DISTANCE}).
 * Use for sounds that belong to one place, such as an enemy dying.
 */
export function playSfxAt(
  world: ENGINE.World | null | undefined,
  url: string,
  position: THREE.Vector3,
  volume = 1,
): void {
  const w = world ?? _sfxWorld;
  if (!url || !w?.globalAudioManager) return;
  applyBusVolumes();
  void w.globalAudioManager.playSoundAtPosition(url, position.clone(), {
    volume,
    bus: 'SFX',
    distanceModel: 'linear',
    maxDistance: POSITIONAL_SFX_MAX_DISTANCE,
  });
}

// ── Music bed ────────────────────────────────────────────────────────────────────
// One looping track on the Music bus, started on the title and kept through Play, pause
// and Retry. The track is a synthesised placeholder (genesys-audio synth, "tense", 8 bars
// at 120 bpm): replace the file, keeping the path, or point MUSIC_BED_URL at your own loop.
// A world change stops every sound, so each mode that wants music starts it again.

export const MUSIC_BED_URL = '@project/assets/audio/music-bed.wav';
/** The bed's own level under the Music bus (the slider scales the bus). */
const MUSIC_BED_VOLUME = 0.35;

type SoundHandle = NonNullable<Awaited<ReturnType<ENGINE.World['globalAudioManager']['playGlobalSound']>>>;

let musicBedHandle: SoundHandle | null = null;
let isMusicBedStarting: boolean = false;

/** Start the bed if it is not already playing. Does nothing on a headless server. */
export async function startMusicBed(world: ENGINE.World): Promise<void> {
  const audio = world.globalAudioManager;
  if (!audio || isMusicBedStarting) return;
  if (musicBedHandle && audio.isSoundPlaying(musicBedHandle)) return;

  isMusicBedStarting = true;
  try {
    musicBedHandle = await audio.playGlobalSound(MUSIC_BED_URL, {
      loop: true,
      volume: MUSIC_BED_VOLUME,
      bus: 'Music',
    });
  } finally {
    isMusicBedStarting = false;
  }
}

/** Stop the bed (the mode is ending). */
export function stopMusicBed(world: ENGINE.World | null): void {
  if (musicBedHandle) {
    world?.globalAudioManager?.stopSound(musicBedHandle);
  }
  musicBedHandle = null;
}
