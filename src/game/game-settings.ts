/**
 * Shared game settings (defaults + localStorage).
 * Consumed by UI (OptionsPanel) and gameplay (FpsPlayerController / GameStateManager).
 *
 * Storage can be blocked (private mode, sandboxed iframe, quota): every read falls back
 * to the default and every write is skipped, so settings never stop the game starting.
 */

const LS_SENSITIVITY = 'fps_mouse_sensitivity';
const LS_MUSIC_VOLUME = 'fps_music_volume';
const LS_EFFECTS_VOLUME = 'fps_effects_volume';

/** Default look sensitivity (maps to DefaultPlayerController.inputSettings.lookSensitivity). */
export const DEFAULT_MOUSE_SENSITIVITY = 0.05;

export const SENSITIVITY_MIN = 0.02;
export const SENSITIVITY_MAX = 0.5;

export const DEFAULT_MUSIC_VOLUME = 1;
export const DEFAULT_EFFECTS_VOLUME = 1;

/**
 * A stored setting as a number in [min, max]; `fallback` when it is missing or not a number.
 * Pure, so tests cover it.
 */
export function parseSetting(raw: string | null, fallback: number, min: number, max: number): number {
  if (raw === null || raw.trim() === '') return fallback;
  const parsed = parseFloat(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

/** localStorage read that never throws: null when storage is missing or blocked. */
function readStored(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/** localStorage write that never throws: skipped when storage is missing or blocked. */
function writeStored(key: string, value: number): void {
  try {
    globalThis.localStorage?.setItem(key, String(value));
  } catch {
    // Blocked storage: the value lasts for this session only.
  }
}

export function getSavedSensitivity(): number {
  return parseSetting(readStored(LS_SENSITIVITY), DEFAULT_MOUSE_SENSITIVITY, SENSITIVITY_MIN, SENSITIVITY_MAX);
}

export function setSavedSensitivity(value: number): void {
  writeStored(LS_SENSITIVITY, value);
}

/** Music bus volume, 0–1. */
export function getSavedMusicVolume(): number {
  return parseSetting(readStored(LS_MUSIC_VOLUME), DEFAULT_MUSIC_VOLUME, 0, 1);
}

export function setSavedMusicVolume(value: number): void {
  writeStored(LS_MUSIC_VOLUME, value);
}

/** Effects (SFX bus) volume, 0–1. */
export function getSavedEffectsVolume(): number {
  return parseSetting(readStored(LS_EFFECTS_VOLUME), DEFAULT_EFFECTS_VOLUME, 0, 1);
}

export function setSavedEffectsVolume(value: number): void {
  writeStored(LS_EFFECTS_VOLUME, value);
}
