/**
 * Matchmaking client for the engine demo. Talks to the Vite `/mm` proxy, which
 * forwards to a local mm-flexmatch. The deployed API rejects this `dev:` token.
 *
 * @module
 */

import {
  MatchmakingError,
} from '../../../src/multiplayer/matchmaking/types.js';

import type {
  CreatePartyOptions,
  IMatchmakingClient,
  MatchmakingHealth,
  MatchmakingMatch,
  MatchmakingMatchKey,
  MatchmakingParty,
  MatchmakingPartyPlayer,
  MatchmakingPartyStatus,
  MatchmakingQueueId,
  MatchmakingQueueInfo,
  MatchmakingTicket,
} from '../../../src/multiplayer/matchmaking/types.js';

const LOCAL_MATCHMAKING_BASE_URL = '/mm';

export interface LocalMatchmakingClientOptions {
  gameId: string;
  /** Read at request time from the demo's player id field. */
  playerId: () => string;
  /**
   * Signed player ticket sent as the bearer. Called per request; the provider caches.
   * Absent or null sends the local `dev:<playerId>` header. A throw fails the request
   * before fetch. Deployed matchmakers must reject `dev:`, verify the JWT against
   * `/api/play/session/ticket/jwks` (`iss`, `aud` of `genesys-matchmaking`, `exp`), and
   * use `sub` as the player. The ticket does not name the game.
   */
  getAuthToken?: () => Promise<string | null>;
}

interface WireParty {
  lobbyId: string;
  hostPlayerId: string;
  gameId?: string;
  queueId: string;
  status: MatchmakingPartyStatus;
  privacy: 'public' | 'private';
  minPlayers: number;
  maxPlayers: number;
  autoStart: boolean;
  players: MatchmakingPartyPlayer[];
  ticketId?: string;
  matchId?: string;
}

export class LocalMatchmakingClient implements IMatchmakingClient {
  private readonly gameId: string;
  private readonly playerId: () => string;
  private readonly getAuthToken: (() => Promise<string | null>) | undefined;

  constructor(options: LocalMatchmakingClientOptions) {
    this.gameId = options.gameId;
    this.playerId = options.playerId;
    this.getAuthToken = options.getAuthToken;
  }

  public async health(): Promise<MatchmakingHealth> {
    return this.request<MatchmakingHealth>('GET', '/health');
  }

  public async listQueues(): Promise<MatchmakingQueueInfo[]> {
    const response = await this.request<{ queues: MatchmakingQueueInfo[] }>('GET', '/v1/queues');
    return response.queues;
  }

  public async createTicket(
    queueId: MatchmakingQueueId,
    skill?: number,
    options?: MatchmakingMatchKey,
  ): Promise<MatchmakingTicket> {
    return this.request<MatchmakingTicket>('POST', '/v1/matchmaking/tickets', withMatchKey(withSkill({
      gameId: this.gameId,
      queueId,
    }, skill), options));
  }

  public async getTicket(ticketId: string): Promise<MatchmakingTicket> {
    return this.request<MatchmakingTicket>('GET', `/v1/matchmaking/tickets/${encodeURIComponent(ticketId)}`);
  }

  public async cancelTicket(ticketId: string): Promise<MatchmakingTicket> {
    return this.request<MatchmakingTicket>(
      'DELETE',
      `/v1/matchmaking/tickets/${encodeURIComponent(ticketId)}`,
    );
  }

  public async getMatch(matchId: string): Promise<MatchmakingMatch> {
    return this.request<MatchmakingMatch>('GET', `/v1/matches/${encodeURIComponent(matchId)}`);
  }

  public async acceptMatch(ticketId: string, accept: boolean): Promise<MatchmakingTicket> {
    return this.request<MatchmakingTicket>(
      'POST',
      `/v1/matchmaking/tickets/${encodeURIComponent(ticketId)}/accept`,
      { accept },
    );
  }

  public async ackConnected(matchId: string): Promise<MatchmakingMatch> {
    return this.request<MatchmakingMatch>('POST', `/v1/matches/${encodeURIComponent(matchId)}/connected`);
  }

  public async createParty(options: CreatePartyOptions): Promise<MatchmakingParty> {
    const wire = await this.request<WireParty>('POST', '/v1/lobbies', withMatchKey(withSkill({
      gameId: this.gameId,
      queueId: options.queueId,
      minPlayers: options.minPlayers,
      maxPlayers: options.maxPlayers,
      privacy: options.privacy ?? 'public',
      autoStart: options.autoStart ?? true,
    }, options.skill), options));
    return toParty(wire);
  }

  public async getParty(partyId: string): Promise<MatchmakingParty> {
    const wire = await this.request<WireParty>('GET', `/v1/lobbies/${encodeURIComponent(partyId)}`);
    return toParty(wire);
  }

  public async joinParty(partyId: string, skill?: number): Promise<MatchmakingParty> {
    const wire = await this.request<WireParty>(
      'POST',
      `/v1/lobbies/${encodeURIComponent(partyId)}/join`,
      skill === undefined ? undefined : { skill },
    );
    return toParty(wire);
  }

  public async leaveParty(partyId: string): Promise<MatchmakingParty> {
    const wire = await this.request<WireParty>('POST', `/v1/lobbies/${encodeURIComponent(partyId)}/leave`);
    return toParty(wire);
  }

  public async setReady(partyId: string, ready: boolean): Promise<MatchmakingParty> {
    const wire = await this.request<WireParty>(
      'POST',
      `/v1/lobbies/${encodeURIComponent(partyId)}/ready`,
      { ready },
    );
    return toParty(wire);
  }

  public async startParty(partyId: string): Promise<MatchmakingParty> {
    const wire = await this.request<WireParty>('POST', `/v1/lobbies/${encodeURIComponent(partyId)}/start`);
    return toParty(wire);
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const playerId = this.playerId().trim();
    if (!playerId) {
      throw new MatchmakingError('Player id is empty');
    }
    const hasBody = body !== undefined;
    const response = await fetch(`${LOCAL_MATCHMAKING_BASE_URL}${path}`, {
      method,
      headers: {
        authorization: await this.authorizationHeader(),
        ...(hasBody ? { 'content-type': 'application/json' } : {}),
      },
      ...(hasBody ? { body: JSON.stringify(body) } : {}),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new MatchmakingError(
        `${method} ${path} failed (${response.status})${detail ? `: ${detail}` : ''}`,
        response.status,
      );
    }

    return await response.json() as T;
  }

  /**
   * Signed ticket when the provider returns one. Null is the local `dev:` header.
   * A provider throw is not replaced with that header.
   */
  private async authorizationHeader(): Promise<string> {
    if (!this.getAuthToken) {
      return `Bearer dev:${this.playerId()}`;
    }
    const token = await this.getAuthToken();
    return token ? `Bearer ${token}` : `Bearer dev:${this.playerId()}`;
  }
}

function withSkill<T extends object>(body: T, skill: number | undefined): T & { skill?: number } {
  if (skill === undefined) {
    return body;
  }
  return { ...body, skill };
}

/** Adds `map` and `matchType` only when set, so a ticket that names neither keeps today's body. */
function withMatchKey<T extends object>(body: T, key: MatchmakingMatchKey | undefined): T & MatchmakingMatchKey {
  return {
    ...body,
    ...(key?.map ? { map: key.map } : {}),
    ...(key?.matchType ? { matchType: key.matchType } : {}),
  };
}

function toParty(wire: WireParty): MatchmakingParty {
  return {
    partyId: wire.lobbyId,
    hostPlayerId: wire.hostPlayerId,
    gameId: wire.gameId,
    queueId: wire.queueId,
    status: wire.status,
    privacy: wire.privacy,
    minPlayers: wire.minPlayers,
    maxPlayers: wire.maxPlayers,
    autoStart: wire.autoStart,
    players: wire.players,
    ticketId: wire.ticketId,
    matchId: wire.matchId,
  };
}
