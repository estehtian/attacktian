/**
 * Joining and leaving an online deathmatch.
 *
 * Joining asks matchmaking for the arena deathmatch; the server then tells this
 * client to load the online scene, so the menu does not switch scenes itself.
 * Leaving disconnects, and the game loop reloads the default (single-player) scene.
 *
 * Matchmaking is only available in the published game: the host injects the
 * matchmaking client. Never set `gameId` or `matchmaking` in game code.
 */

import * as ENGINE from '@gnsx/genesys.js';

import { CONNECTION_LOST_AFTER_SEC } from '../const.js';

export type OnlineSearchResult =
  | { kind: 'joined' }
  | { kind: 'cancelled' }
  | { kind: 'failed'; message: string };

/** Queue for the arena deathmatch and connect when a match is found. */
export async function findOnlineDeathmatch(
  world: ENGINE.World,
  onStatusText: (text: string) => void,
): Promise<OnlineSearchResult> {
  const loop = world.gameLoop;
  if (!loop) return { kind: 'failed', message: searchErrorText('') };

  try {
    await loop.findMatch({
      queueId: DEATHMATCH_QUEUE,
      map: ARENA_MAP,
      matchType: DEATHMATCH_MATCH_TYPE,
      onStatus: (status) => onStatusText(searchStatusText(status)),
    });
    // `ackError` on the result still means connected; the server takes it from here.
    return { kind: 'joined' };
  } catch (error) {
    if (error instanceof ENGINE.MatchmakingError && error.aborted) {
      return { kind: 'cancelled' };
    }
    console.error('[online-match] findMatch failed:', error);
    const message = error instanceof Error ? error.message : String(error);
    return { kind: 'failed', message: searchErrorText(message) };
  }
}

/** Stop an in-flight search (the pending findOnlineDeathmatch resolves as cancelled). */
export async function cancelOnlineSearch(world: ENGINE.World): Promise<void> {
  await world.gameLoop?.cancelMatch();
}

/**
 * Leave the server; the game loop reloads the single-player scene and its menu.
 * Also the way out of a match whose server stopped answering (connection lost).
 * If the disconnect fails part-way, loads the single-player scene directly.
 * @returns False when the player is still in the match (the caller gives control back).
 */
export async function leaveOnlineMatch(world: ENGINE.World): Promise<boolean> {
  const loop = world.gameLoop;
  if (!loop) return false;
  try {
    await loop.disconnectFromServer();
    return true;
  } catch (error) {
    console.error('[online-match] Disconnect failed; loading the menu scene directly:', error);
  }
  try {
    await loop.openLevel(SOLO_MISSION_SCENE);
    return true;
  } catch (error) {
    console.error('[online-match] Could not load the menu scene:', error);
    return false;
  }
}

// ── Match routing (pure, tested) ──────────────────────────────────────────────────────────

/** Matchmaking queue for free-for-all: up to 8 players (starts with 4 after 30 s). */
export const DEATHMATCH_QUEUE = 'ffa-8';

/** Map name sent to matchmaking for the sample arena. */
export const ARENA_MAP = 'arena';
/** Match type sent to matchmaking for free-for-all deathmatch. */
export const DEATHMATCH_MATCH_TYPE = 'deathmatch';

/** Online deathmatch scene (also the project's default server scene). */
export const ONLINE_ARENA_SCENE = '@project/assets/online-arena.genesys-scene';

/** Single-player mission scene (the project's default scene), home of the main menu. */
export const SOLO_MISSION_SCENE = '@project/assets/default.genesys-scene';

export interface MatchKey {
  map: string;
  matchType: string;
}

interface MatchRoute extends MatchKey {
  scene: string;
}

const ROUTES: readonly MatchRoute[] = [
  { map: ARENA_MAP, matchType: DEATHMATCH_MATCH_TYPE, scene: ONLINE_ARENA_SCENE },
];

/**
 * The scene for a match key, or null to stay on the scene the server booted
 * (no key, as in the editor or a local server, or a key with no route).
 */
export function sceneForMatch(key: MatchKey): string | null {
  if (!key.map && !key.matchType) return null;
  const route = ROUTES.find((r) => r.map === key.map && r.matchType === key.matchType);
  return route?.scene ?? null;
}

// ── Search text (pure, tested) ────────────────────────────────────────────────────────────

/** One line for a matchmaking ticket status (QUEUED, SEARCHING, PLACING, …). */
export function searchStatusText(status: string): string {
  switch (status) {
    case 'QUEUED':
    case 'SEARCHING':
      return 'Searching for players…';
    case 'REQUIRES_ACCEPTANCE':
      return 'Match found…';
    case 'PLACING':
    case 'COMPLETED':
      return 'Match found. Joining…';
    case 'TIMED_OUT':
      return 'No match found in time.';
    case 'CANCELLED':
      return 'Search cancelled.';
    default:
      return 'Searching…';
  }
}

/**
 * A short, fixed sentence for a failed search. The raw error goes to the console,
 * never to the screen.
 */
export function searchErrorText(errorMessage: string): string {
  if (/requires a client/i.test(errorMessage)) {
    return 'Online play works in the published game. In the editor, test with the Network menu.';
  }
  if (/timed? ?out/i.test(errorMessage)) {
    return 'No match found in time. Try again.';
  }
  return 'Could not join a match. Try again.';
}

// ── Connection watchdog (pure, tested) ────────────────────────────────────────────────────

export { CONNECTION_LOST_AFTER_SEC };

export interface ConnectionWatch {
  /** Messages received so far, as last seen. */
  readonly lastCount: number;
  /** Clock time (seconds) when the count last grew, or watching started. */
  readonly lastProgressSec: number;
}

/** Record the latest received-message count at `nowSec`. */
export function watchConnection(
  previous: ConnectionWatch | null,
  messagesReceived: number,
  nowSec: number,
): ConnectionWatch {
  if (previous === null || messagesReceived !== previous.lastCount) {
    return { lastCount: messagesReceived, lastProgressSec: nowSec };
  }
  return previous;
}

/** True once nothing has arrived for `timeoutSec`. */
export function isConnectionLost(
  watch: ConnectionWatch,
  nowSec: number,
  timeoutSec: number = CONNECTION_LOST_AFTER_SEC,
): boolean {
  return nowSec - watch.lastProgressSec >= timeoutSec;
}
