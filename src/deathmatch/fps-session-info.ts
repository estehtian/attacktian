/**
 * FpsSessionInfo — the match state every client reads (phase, time left,
 * kill limit, winner). Written only by the server's FpsDeathmatchGameMode;
 * per-player kills and deaths live on the built-in PlayerInfo.
 */

import * as ENGINE from '@gnsx/genesys.js';

import type { MatchPhase } from './deathmatch-rules.js';

@ENGINE.GameClass()
export class FpsSessionInfo extends ENGINE.GameSessionInfo {
  /** Current MatchPhase (stored as a plain string on the wire; read it with {@link phase}). */
  @ENGINE.property({ type: 'string', replicate: true, transient: true, hidden: true, net: { netType: 'string' } })
  public matchPhase: string = 'waiting';

  /** Seconds left in the current phase. */
  @ENGINE.property({
    type: 'number',
    replicate: true,
    transient: true,
    hidden: true,
    net: { netType: 'float', quantization: { mode: 'scale', scale: 10 } },
  })
  public phaseTimeLeft: number = 0;

  @ENGINE.property({ type: 'number', replicate: true, transient: true, hidden: true, net: { netType: 'uint' } })
  public killLimit: number = 0;

  @ENGINE.property({ type: 'number', replicate: true, transient: true, hidden: true, net: { netType: 'uint' } })
  public minPlayers: number = 0;

  /** Display name of the last match's winner; empty outside results. Render as text only. */
  @ENGINE.property({ type: 'string', replicate: true, transient: true, hidden: true, net: { netType: 'string' } })
  public winnerName: string = '';

  public get phase(): MatchPhase {
    const value = this.matchPhase;
    return value === 'countdown' || value === 'playing' || value === 'results' ? value : 'waiting';
  }
}
