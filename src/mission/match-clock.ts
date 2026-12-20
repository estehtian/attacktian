/**
 * MatchClock — elapsed play time that stops while paused or on a result screen.
 * Pure (no engine import) so tests can drive it with fake timestamps.
 */

export class MatchClock {
  private accumulatedMs: number = 0;
  private runningSinceMs: number | null = null;

  public get isRunning(): boolean {
    return this.runningSinceMs !== null;
  }

  /** Zero the clock and stop it. */
  public reset(): void {
    this.accumulatedMs = 0;
    this.runningSinceMs = null;
  }

  /** Start or resume counting. No-op while already running. */
  public start(nowMs: number): void {
    if (this.runningSinceMs !== null) return;
    this.runningSinceMs = nowMs;
  }

  /** Stop counting and keep the time so far. No-op while stopped. */
  public pause(nowMs: number): void {
    if (this.runningSinceMs === null) return;
    this.accumulatedMs += Math.max(0, nowMs - this.runningSinceMs);
    this.runningSinceMs = null;
  }

  public elapsedMs(nowMs: number): number {
    const running = this.runningSinceMs === null ? 0 : Math.max(0, nowMs - this.runningSinceMs);
    return this.accumulatedMs + running;
  }
}
