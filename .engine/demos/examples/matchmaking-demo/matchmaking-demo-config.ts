/**
 * Query overrides for the matchmaking demo.
 * The demo always calls the Vite `/mm` proxy (local mm-flexmatch). It does not call a deployed API.
 * `?demo=matchmaking` (or legacy `?game=Matchmaking Demo`) opens this demo in the engine launcher.
 * `?game=` selects the game id placement will boot once the demo is running.
 */

/** Used when `?game=` is absent. The local stub still needs a game id. */
export const MM_DEFAULT_GAME_ID = 'vendetta';

function queryParam(name: string): string | undefined {
  if (typeof window === 'undefined') {
    return undefined;
  }
  return new URLSearchParams(window.location.search).get(name)?.trim();
}

/** Game id from `?game=` when present. */
export function resolveMatchmakingGameId(): string {
  return queryParam('game') ?? MM_DEFAULT_GAME_ID;
}
