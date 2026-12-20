/**
 * MatchSummary — what the result screen shows when a match ends.
 * Every mode builds one; MatchEndHud renders it as plain text.
 * Pure (no engine import) so tests can check the wording and numbers.
 */

export interface MatchStat {
  label: string;
  value: string;
}

export interface MatchSummary {
  title: string;
  subtitle: string;
  stats: MatchStat[];
}

export interface MissionResult {
  elapsedMs: number;
  kills: number;
  deaths: number;
}

/** `m:ss` (or `h:mm:ss` past an hour). Negative or non-finite input reads as 0:00. */
export function formatDuration(ms: number): string {
  const totalSeconds = Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${ss}`;
  }
  return `${minutes}:${ss}`;
}

/** Result screen for the single-player objective mission. */
export function buildMissionSummary(result: MissionResult): MatchSummary {
  return {
    title: 'Level Complete',
    subtitle: 'Mission Accomplished',
    stats: [
      { label: 'Time', value: formatDuration(result.elapsedMs) },
      { label: 'Kills', value: String(Math.max(0, Math.floor(result.kills))) },
      { label: 'Deaths', value: String(Math.max(0, Math.floor(result.deaths))) },
    ],
  };
}
