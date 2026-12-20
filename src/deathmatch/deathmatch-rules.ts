/**
 * Deathmatch rules: the match phase machine, the ranking and the banner text.
 * Pure (no engine import) so the rules can be unit-tested. FpsDeathmatchGameMode
 * runs them on the server and replicates the result through FpsSessionInfo.
 *
 *   waiting ──(enough players)──▶ countdown ──(timer)──▶ playing ──(kill limit or time)──▶ results
 *      ▲                              │                    │                                  │
 *      └──────(too few players)───────┴────────────────────┘        (timer) ──▶ countdown / waiting
 */

import { formatDuration } from '../game/match-summary.js';

export type MatchPhase = 'waiting' | 'countdown' | 'playing' | 'results';

export interface MatchSettings {
  /** Players needed to start (and keep) a match. */
  minPlayers: number;
  /** Seconds of "Match starts in…" before play. */
  countdownSec: number;
  /** Match length, seconds. */
  timeLimitSec: number;
  /** Kills that win the match at once. */
  killLimit: number;
  /** Seconds the results stay up before the next match. */
  resultsSec: number;
}

export interface MatchState {
  phase: MatchPhase;
  /** Seconds left in the current phase (0 while waiting). */
  timeLeftSec: number;
}

export type MatchEvent =
  | 'countdownStarted'
  | 'countdownCancelled'
  | 'matchStarted'
  | 'matchEnded'
  | 'matchAborted';

export interface MatchTick {
  dtSec: number;
  playerCount: number;
  /** Highest kill count among players this match. */
  topKills: number;
}

export interface MatchStep {
  state: MatchState;
  /** What changed this tick, for the GameMode to act on; null when nothing did. */
  event: MatchEvent | null;
}

export const INITIAL_MATCH_STATE: Readonly<MatchState> = { phase: 'waiting', timeLeftSec: 0 };

/** Advance the match by one server tick. */
export function stepMatch(state: MatchState, tick: MatchTick, settings: MatchSettings): MatchStep {
  const enough = tick.playerCount >= settings.minPlayers;
  const timeLeft = Math.max(0, state.timeLeftSec - Math.max(0, tick.dtSec));

  switch (state.phase) {
    case 'waiting':
      return enough
        ? { state: { phase: 'countdown', timeLeftSec: settings.countdownSec }, event: 'countdownStarted' }
        : { state, event: null };

    case 'countdown':
      if (!enough) return { state: { ...INITIAL_MATCH_STATE }, event: 'countdownCancelled' };
      if (timeLeft <= 0) {
        return { state: { phase: 'playing', timeLeftSec: settings.timeLimitSec }, event: 'matchStarted' };
      }
      return { state: { phase: 'countdown', timeLeftSec: timeLeft }, event: null };

    case 'playing':
      if (!enough) return { state: { ...INITIAL_MATCH_STATE }, event: 'matchAborted' };
      if (tick.topKills >= settings.killLimit || timeLeft <= 0) {
        return { state: { phase: 'results', timeLeftSec: settings.resultsSec }, event: 'matchEnded' };
      }
      return { state: { phase: 'playing', timeLeftSec: timeLeft }, event: null };

    case 'results':
      if (timeLeft > 0) return { state: { phase: 'results', timeLeftSec: timeLeft }, event: null };
      return enough
        ? { state: { phase: 'countdown', timeLeftSec: settings.countdownSec }, event: 'countdownStarted' }
        : { state: { ...INITIAL_MATCH_STATE }, event: null };
  }
}

export interface ScoreEntry {
  name: string;
  kills: number;
  deaths: number;
}

/** Best first: most kills, then fewest deaths, then name. Does not change the input. */
export function rankPlayers<T extends ScoreEntry>(players: readonly T[]): T[] {
  return [...players].sort((a, b) =>
    b.kills - a.kills || a.deaths - b.deaths || a.name.localeCompare(b.name),
  );
}

/**
 * The match winner, or null for a draw: nobody scored, or the top two are level
 * on kills and deaths (the name only orders the scoreboard, it does not win).
 */
export function pickWinner<T extends ScoreEntry>(players: readonly T[]): T | null {
  const [best, runnerUp] = rankPlayers(players);
  if (!best || best.kills <= 0) return null;
  if (runnerUp && runnerUp.kills === best.kills && runnerUp.deaths === best.deaths) return null;
  return best;
}

export interface BannerInput {
  phase: MatchPhase;
  timeLeftSec: number;
  playerCount: number;
  minPlayers: number;
  killLimit: number;
}

/** The one-line match status shown at the top of the HUD. */
export function matchBannerText(input: BannerInput): string {
  const seconds = Math.max(0, Math.ceil(input.timeLeftSec));
  switch (input.phase) {
    case 'waiting':
      return `Waiting for players (${input.playerCount}/${input.minPlayers})`;
    case 'countdown':
      return `Match starts in ${seconds}`;
    case 'playing':
      return `First to ${input.killLimit} kills · ${formatDuration(input.timeLeftSec * 1000)}`;
    case 'results':
      return `Next match in ${seconds}`;
  }
}
