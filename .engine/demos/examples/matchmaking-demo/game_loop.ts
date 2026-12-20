import * as ENGINE from '@gnsx/genesys.js';

import { Demo } from '../../launcher/demo-metadata.js';

import { LocalMatchmakingClient } from './local-matchmaking-client.js';
import { resolveMatchmakingGameId } from './matchmaking-demo-config.js';

/**
 * End-to-end matchmaking flow against the mm-flexmatch API.
 *
 * Solo queue and party queue both go through the engine matchmaking controller,
 * which polls, connects to the placed gameserver, and acks the connection.
 *
 * Talks only to the local `/mm` proxy (`pnpm dev:api` in mm-flexmatch, then
 * `pnpm matchmaking-demo-server` here). The deployed API rejects this demo's `dev:` token.
 * `?demo=matchmaking` opens this demo from the engine launcher. `?game=` selects the
 * game id placement will boot (default `vendetta`).
 *
 * Placement hands out an Agones game server (packages/engine/gameserver) running that
 * game's published bundle, over WebTransport.
 *
 * Open the demo in two tabs to fill a `solo-1v1` match.
 */
@Demo({ name: 'Matchmaking Demo', color: '#1E88E5' })
export class MatchmakingDemo extends ENGINE.BaseGameLoop {
  private layout: ENGINE.UILayout | null = null;
  private connected: boolean = false;
  private responding: boolean = false;
  private queues: Map<string, ENGINE.MatchmakingQueueInfo> = new Map();
  private apiProbe: ReturnType<typeof setTimeout> | null = null;
  private announcedTicketId: string | null = null;

  constructor(container: HTMLElement) {
    const gameId = resolveMatchmakingGameId();
    let readPlayerId = (): string => '';
    const client = new LocalMatchmakingClient({
      gameId,
      playerId: () => readPlayerId(),
    });
    super(container, {
      gameId,
      matchmaking: { client },
    });
    readPlayerId = () => this.readPlayerId();
  }

  protected override async preStart(): Promise<void> {
    ENGINE.GameBuilder.createDefaultLighting(this.world);
    ENGINE.GameBuilder.createDefaultEnvironment(this.world);
    ENGINE.GameBuilder.createDefaultGround(this.world);

    this.matchmaking.onParty.add((party) => {
      this.renderParty(party);
    });
    this.setupUI();
    void this.checkApi();
    void this.loadQueues();
  }

  //==================================================================
  // Flow
  //==================================================================

  /**
   * Re-probes while unreachable, so restarting the API (or this dev server)
   * clears the banner instead of leaving a stale "unreachable" all session.
   */
  private async checkApi(): Promise<void> {
    try {
      const health = await this.matchmaking.health();
      const stage = health.stage ?? 'unknown';
      this.setText('#mm-api', `reachable (stage: ${stage})`);
      if (stage !== 'local') {
        this.log(`API stage is "${stage}" — dev:<playerId> auth only works on local`, 'warn');
      }
      if (this.apiProbe !== null) {
        this.log('Matchmaking API is back', 'ok');
        clearTimeout(this.apiProbe);
        this.apiProbe = null;
      }
    } catch {
      this.setText('#mm-api', 'unreachable — retrying');
      if (this.apiProbe === null) {
        this.log('Matchmaking API unreachable — run `pnpm dev:api` in mm-flexmatch', 'error');
      } else {
        clearTimeout(this.apiProbe);
      }
      this.apiProbe = setTimeout(() => {
        void this.checkApi();
        void this.loadQueues();
      }, 5000);
    }
  }

  private async loadQueues(): Promise<void> {
    try {
      const queues = await this.matchmaking.listQueues();
      this.queues = new Map(queues.map((queue) => [queue.queueId, queue]));
      this.populateQueueOptions(queues);
      this.syncLobbySizeBounds();
    } catch {
      // The select keeps its static fallback options.
    }
  }

  private async startSoloSearch(): Promise<void> {
    if (!this.bindPlayerFromInput()) {
      return;
    }
    const queueId = this.readQueueId();
    this.setText('#mm-client-id', '—');
    this.log(`Queuing ${this.readPlayerId()} on ${queueId}…`);
    this.setSearching(true);

    try {
      const result = await this.findMatch({
        queueId,
        skill: 1000,
        onStatus: (status) => {
          this.setStatus(status);
        },
        onTicket: (ticket) => {
          this.setText('#mm-ticket', ticket.ticketId);
          this.updateAcceptanceUi(ticket);
        },
      });
      this.showMatch(result);
    } catch (error) {
      if (!isAborted(error)) {
        this.log(describeError(error), 'error');
      }
    } finally {
      this.hideAcceptanceUi();
      this.setSearching(false);
    }
  }

  private async cancelSearch(): Promise<void> {
    this.log('Cancelling search…');
    await this.cancelMatch();
    this.hideAcceptanceUi();
    this.setSearching(false);
    this.exitPartyView();
  }

  private async createParty(): Promise<void> {
    if (!this.bindPlayerFromInput()) {
      return;
    }
    const queueId = this.readQueueId();
    const size = this.readLobbySize();
    const autoStart = this.readAutoStart();

    try {
      const party = await this.matchmaking.createParty({
        queueId,
        minPlayers: size,
        maxPlayers: size,
        autoStart,
        skill: 1000,
      });
      if (!autoStart) {
        this.log('Auto-start off — the host queues the party with Start', 'warn');
      }
      this.log(`Party ${party.partyId} created for ${String(size)} on ${queueId}`, 'ok');
      this.announcedTicketId = null;
      void this.watchParty();
    } catch (error) {
      this.log(describeError(error), 'error');
    }
  }

  private async joinParty(): Promise<void> {
    const input = this.layout?.querySelector('#mm-lobby-join-id') as HTMLInputElement | null;
    const partyId = input?.value.trim();
    if (!partyId) {
      this.log('Paste a party id first', 'warn');
      return;
    }
    if (!this.bindPlayerFromInput()) {
      return;
    }

    try {
      const party = await this.matchmaking.joinParty(partyId, { skill: 1000 });
      this.log(`Joined party ${party.partyId}`, 'ok');
      this.announcedTicketId = null;
      void this.watchParty();
    } catch (error) {
      this.log(describeError(error), 'error');
    }
  }

  private async watchParty(): Promise<void> {
    this.setSearching(true);
    try {
      const result = await this.matchmaking.followParty({
        onStatus: (status) => {
          this.setStatus(status);
        },
        onTicket: (ticket) => {
          if (ticket.ticketId !== this.announcedTicketId) {
            this.announcedTicketId = ticket.ticketId;
            this.log(`Party queued (ticket ${ticket.ticketId})`, 'ok');
          }
          this.setText('#mm-ticket', ticket.ticketId);
          this.updateAcceptanceUi(ticket);
        },
      });
      this.showMatch(result);
    } catch (error) {
      if (!isAborted(error)) {
        this.log(describeError(error), 'error');
      }
      this.exitPartyView();
    } finally {
      this.hideAcceptanceUi();
      this.setSearching(false);
    }
  }

  private async toggleReady(): Promise<void> {
    const button = this.layout?.querySelector('#mm-lobby-ready') as HTMLButtonElement | null;
    const next = button?.dataset.ready !== 'true';
    try {
      await this.matchmaking.setReady(next);
    } catch (error) {
      this.log(describeError(error), 'error');
    }
  }

  private async startParty(): Promise<void> {
    try {
      await this.matchmaking.startParty();
    } catch (error) {
      this.log(describeError(error), 'error');
    }
  }

  private async leaveParty(): Promise<void> {
    try {
      await this.matchmaking.leaveParty();
      this.log('Left the party');
    } catch (error) {
      this.log(describeError(error), 'error');
    }
    this.exitPartyView();
  }

  private exitPartyView(): void {
    this.announcedTicketId = null;
    this.setLobbyView(false);
  }

  private async respondToMatch(accept: boolean): Promise<void> {
    if (this.responding) {
      return;
    }
    this.responding = true;
    this.setAcceptanceBusy(true);
    try {
      const ticket = await this.acceptMatch(accept);
      this.log(accept ? 'Accepted — waiting for the rest of the squad' : 'Declined', accept ? 'ok' : 'warn');
      this.updateAcceptanceUi(ticket);
    } catch (error) {
      this.log(describeError(error), 'error');
    } finally {
      this.responding = false;
      this.setAcceptanceBusy(false);
    }
  }

  private showMatch(result: ENGINE.MatchmakingResult): void {
    this.connected = true;
    const info = result.connectionInfo;
    const webTransport = info.transport === 'webtransport' || Boolean(info.serverCertificateHashes?.length);
    const serverUrl = webTransport ? info.url : `ws://${info.host}:${info.port}`;
    this.setText('#mm-ticket', result.ticket.ticketId);
    this.setText('#mm-match', result.match.matchId);
    this.setText('#mm-session', info.sessionId);
    this.setText('#mm-server', serverUrl ?? '—');
    const session = this.world.netWorld.getGameSession();
    const clientId = session?.getAssignedClientId();
    this.setText('#mm-client-id', clientId === undefined ? 'connected' : String(clientId));
    this.log(`Matched with ${result.match.players.map((player) => player.playerId).join(', ')}`, 'ok');
    this.log(`Connected to "${session?.getDescription().sessionId ?? 'session'}"`, 'ok');
    if (result.ackError) {
      this.log(`Connected, but the ack failed: ${result.ackError.message}`, 'warn');
    } else {
      this.log('Acked connection', 'ok');
    }
  }

  /** The dev bearer is this field. The controller does not keep an account id. */
  private bindPlayerFromInput(): boolean {
    if (this.readPlayerId()) {
      return true;
    }
    this.log('Enter a player id', 'error');
    return false;
  }

  //==================================================================
  // UI
  //==================================================================

  private setupUI(): void {
    const template = `
      <div class="mm-panel">
        <div class="mm-title">Matchmaking → Engine</div>
        <div class="mm-api-row">API <span id="mm-api">checking…</span></div>

        <label class="mm-field">Player
          <input id="mm-player" type="text" value="{{playerId}}" spellcheck="false" />
        </label>
        <label class="mm-field">Queue
          <select id="mm-queue">
            <option value="solo-1v1">solo-1v1 (2 players)</option>
            <option value="squad-4v4">squad-4v4 (8 players)</option>
            <option value="ffa-8">ffa-8 (8 players)</option>
          </select>
        </label>

        <div class="mm-actions">
          <button class="mm-btn mm-btn-primary" id="mm-find">Find match</button>
          <button class="mm-btn" id="mm-cancel" disabled>Cancel</button>
        </div>
        <div class="mm-accept" id="mm-accept" hidden>
          <div class="mm-accept-copy" id="mm-accept-copy">Match found — accept to lock in</div>
          <div class="mm-actions">
            <button class="mm-btn mm-btn-accept" id="mm-yes">Accept</button>
            <button class="mm-btn mm-btn-decline" id="mm-no">Decline</button>
          </div>
        </div>

        <div class="mm-divider"></div>
        <div class="mm-lobby-head">Or queue as a party</div>
        <div id="mm-lobby-idle">
          <label class="mm-field">Party size
            <input id="mm-lobby-size" type="number" min="2" max="8" step="1" value="2" />
          </label>
          <div class="mm-lobby-size-hint" id="mm-lobby-size-hint">A party of 2 fills solo-1v1.</div>
          <label class="mm-check">
            <input type="checkbox" id="mm-lobby-autostart" checked />
            Auto-start when everyone is ready
          </label>
          <div class="mm-actions">
            <button class="mm-btn" id="mm-lobby-create">Create party</button>
          </div>
          <label class="mm-field">Join party
            <input id="mm-lobby-join-id" type="text" placeholder="paste party id" spellcheck="false" />
          </label>
          <div class="mm-actions">
            <button class="mm-btn" id="mm-lobby-join">Join</button>
          </div>
        </div>
        <div id="mm-lobby-active" hidden>
          <div class="mm-lobby-id">
            <code id="mm-lobby-id">—</code>
            <button class="mm-copy" id="mm-lobby-copy" title="Copy party id">copy</button>
          </div>
          <div class="mm-lobby-meta" id="mm-lobby-meta">—</div>
          <ul class="mm-roster" id="mm-lobby-roster"></ul>
          <div class="mm-actions">
            <button class="mm-btn mm-btn-primary" id="mm-lobby-ready" data-ready="false">Ready</button>
            <button class="mm-btn" id="mm-lobby-start">Start</button>
            <button class="mm-btn" id="mm-lobby-leave">Leave</button>
          </div>
        </div>

        <div class="mm-divider"></div>
        <div class="mm-facts">
          <span>Status</span><span id="mm-status">idle</span>
          <span>Ticket</span><span id="mm-ticket">—</span>
          <span>Match</span><span id="mm-match">—</span>
          <span>Session</span><span id="mm-session">—</span>
          <span>Server</span><span id="mm-server">—</span>
          <span>Client ID</span><span id="mm-client-id">—</span>
        </div>

        <ul class="mm-log" id="mm-log"></ul>
        <div class="mm-hint">Solo: one tab per player id. Party: create a party, paste the id in another tab, everyone readies up — the roster queues as one ticket.</div>
      </div>
    `;

    const styles = `
      .mm-panel {
        position: absolute;
        top: 16px;
        left: 16px;
        z-index: 1500;
        width: 320px;
        padding: 14px 16px;
        display: flex;
        flex-direction: column;
        gap: 8px;
        font-family: 'Inter', 'Arial', sans-serif;
        font-size: 13px;
        color: #f5f5f5;
        background: rgba(12, 16, 24, 0.86);
        border: 1px solid rgba(255, 255, 255, 0.12);
        border-radius: 10px;
        backdrop-filter: blur(6px);
      }
      .mm-title { font-size: 16px; font-weight: 700; }
      .mm-api-row { color: rgba(255, 255, 255, 0.6); font-size: 12px; }
      .mm-api-row span { color: #f5f5f5; }
      .mm-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: rgba(255, 255, 255, 0.6); }
      .mm-field input, .mm-field select {
        padding: 6px 8px;
        font-size: 13px;
        font-family: inherit;
        color: #f5f5f5;
        background: rgba(255, 255, 255, 0.08);
        border: 1px solid rgba(255, 255, 255, 0.18);
        border-radius: 6px;
      }
      .mm-actions { display: flex; gap: 8px; margin-top: 2px; }
      .mm-btn {
        flex: 1;
        padding: 8px 12px;
        font-size: 13px;
        font-weight: 600;
        font-family: inherit;
        color: #f5f5f5;
        background: rgba(255, 255, 255, 0.12);
        border: 1px solid rgba(255, 255, 255, 0.2);
        border-radius: 6px;
        cursor: pointer;
      }
      .mm-btn-primary { background: #1E88E5; border-color: #1565C0; }
      .mm-btn-accept { background: #2E7D32; border-color: #1B5E20; }
      .mm-btn-decline { background: #C62828; border-color: #8E0000; }
      .mm-btn:disabled { opacity: 0.45; cursor: not-allowed; }
      .mm-accept {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 8px;
        background: rgba(255, 193, 7, 0.12);
        border: 1px solid rgba(255, 193, 7, 0.35);
        border-radius: 8px;
      }
      .mm-accept[hidden] { display: none; }
      .mm-accept-copy { font-size: 12px; color: #FFE082; }
      .mm-divider { height: 1px; background: rgba(255, 255, 255, 0.12); margin: 2px 0; }
      .mm-lobby-head { font-size: 12px; font-weight: 600; color: rgba(255, 255, 255, 0.6); }
      #mm-lobby-idle, #mm-lobby-active { display: flex; flex-direction: column; gap: 8px; }
      #mm-lobby-idle[hidden], #mm-lobby-active[hidden] { display: none; }
      .mm-lobby-id { display: flex; align-items: center; gap: 6px; }
      .mm-lobby-id code {
        flex: 1;
        font-size: 11px;
        word-break: break-all;
        color: #90CAF9;
      }
      .mm-copy {
        padding: 2px 6px;
        font-size: 11px;
        font-family: inherit;
        color: #f5f5f5;
        background: rgba(255, 255, 255, 0.12);
        border: 1px solid rgba(255, 255, 255, 0.2);
        border-radius: 4px;
        cursor: pointer;
      }
      .mm-lobby-meta { font-size: 11px; color: rgba(255, 255, 255, 0.5); }
      .mm-lobby-size-hint { margin-top: -4px; font-size: 11px; color: #90CAF9; }
      .mm-check {
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: 11px;
        color: rgba(255, 255, 255, 0.6);
      }
      .mm-roster { margin: 0; padding: 0; list-style: none; font-size: 12px; }
      .mm-roster li {
        display: flex;
        justify-content: space-between;
        gap: 8px;
        padding: 3px 0;
        border-top: 1px solid rgba(255, 255, 255, 0.07);
      }
      .mm-roster .mm-roster-state { color: rgba(255, 255, 255, 0.45); }
      .mm-roster li.ready .mm-roster-state { color: #7BD88F; }
      .mm-roster li.me { font-weight: 700; }
      .mm-facts {
        display: grid;
        grid-template-columns: 74px 1fr;
        gap: 3px 8px;
        padding-top: 4px;
        font-size: 12px;
      }
      .mm-facts > span:nth-child(odd) { color: rgba(255, 255, 255, 0.5); }
      .mm-facts > span:nth-child(even) { font-family: 'SFMono-Regular', Menlo, monospace; word-break: break-all; }
      .mm-log {
        margin: 0;
        padding: 0;
        list-style: none;
        max-height: 140px;
        overflow-y: auto;
        font-size: 12px;
        line-height: 1.45;
      }
      .mm-log li { padding: 2px 0; border-top: 1px solid rgba(255, 255, 255, 0.07); }
      .mm-log li.ok { color: #7BD88F; }
      .mm-log li.warn { color: #FFCC66; }
      .mm-log li.error { color: #FF7A7A; }
      .mm-hint { font-size: 11px; color: rgba(255, 255, 255, 0.45); }
    `;

    this.layout = this.world.uiManager.createLayout('matchmaking-demo-panel', {
      template,
      styles,
      data: { playerId: '' },
    });

    this.layout.querySelector('#mm-find')?.addEventListener('click', () => {
      void this.startSoloSearch();
    });
    this.layout.querySelector('#mm-cancel')?.addEventListener('click', () => {
      void this.cancelSearch();
    });
    this.layout.querySelector('#mm-yes')?.addEventListener('click', () => {
      void this.respondToMatch(true);
    });
    this.layout.querySelector('#mm-no')?.addEventListener('click', () => {
      void this.respondToMatch(false);
    });
    this.layout.querySelector('#mm-queue')?.addEventListener('change', () => {
      this.syncLobbySizeBounds();
    });
    this.layout.querySelector('#mm-lobby-create')?.addEventListener('click', () => {
      void this.createParty();
    });
    this.layout.querySelector('#mm-lobby-join')?.addEventListener('click', () => {
      void this.joinParty();
    });
    this.layout.querySelector('#mm-lobby-ready')?.addEventListener('click', () => {
      void this.toggleReady();
    });
    this.layout.querySelector('#mm-lobby-start')?.addEventListener('click', () => {
      void this.startParty();
    });
    this.layout.querySelector('#mm-lobby-leave')?.addEventListener('click', () => {
      void this.leaveParty();
    });
    this.layout.querySelector('#mm-lobby-copy')?.addEventListener('click', () => {
      void this.copyLobbyId();
    });
  }

  private populateQueueOptions(queues: ENGINE.MatchmakingQueueInfo[]): void {
    const select = this.layout?.querySelector('#mm-queue') as HTMLSelectElement | null;
    if (!select || queues.length === 0) {
      return;
    }
    const previous = select.value;
    select.textContent = '';
    for (const queue of queues) {
      const option = document.createElement('option');
      option.value = queue.queueId;
      option.textContent = `${queue.queueId} (${String(queue.minPlayers)} players${queue.acceptanceRequired ? ', accept' : ''})`;
      select.append(option);
    }
    if (queues.some((queue) => queue.queueId === previous)) {
      select.value = previous;
    }
  }

  /**
   * Lobby size means party size, not total match size. Pick the shape each
   * queue is designed to demonstrate while still allowing custom party sizes.
   */
  private syncLobbySizeBounds(): void {
    const input = this.layout?.querySelector('#mm-lobby-size') as HTMLInputElement | null;
    const queue = this.queues.get(this.readQueueId());
    if (!input || !queue) {
      return;
    }
    const recommended = queue.queueId === 'squad-4v4' ? queue.teamSize : queue.maxPlayers;
    // A squad party is one premade team, not both sides of the match.
    input.max = String(queue.queueId === 'squad-4v4' ? queue.teamSize : queue.maxPlayers);
    input.value = String(recommended);

    const hint = queue.queueId === 'squad-4v4'
      ? 'Party of 4; matchmaking combines it with another party of 4.'
      : queue.queueId === 'ffa-8'
        ? 'Party of 8 fills the FFA match; smaller parties wait for more tickets.'
        : 'Party of 2 fills the solo-1v1 match.';
    this.setText('#mm-lobby-size-hint', hint);
  }

  private renderParty(party: ENGINE.MatchmakingParty): void {
    this.setLobbyView(true);
    this.setText('#mm-lobby-id', party.partyId);

    const readyCount = party.players.filter((player) => player.ready).length;
    this.setText(
      '#mm-lobby-meta',
      `${party.status} · ${party.queueId} · ${String(party.players.length)}/${String(party.maxPlayers)} · ${String(readyCount)} ready`,
    );

    const list = this.layout?.querySelector('#mm-lobby-roster');
    if (list) {
      list.textContent = '';
      for (const player of party.players) {
        const item = document.createElement('li');
        const isMe = player.playerId === this.readPlayerId();
        item.className = [player.ready ? 'ready' : '', isMe ? 'me' : ''].filter(Boolean).join(' ');

        const name = document.createElement('span');
        name.textContent = player.playerId === party.hostPlayerId
          ? `${player.playerId} (host)`
          : player.playerId;

        const state = document.createElement('span');
        state.className = 'mm-roster-state';
        state.textContent = player.ready ? 'ready' : 'waiting';

        item.append(name, state);
        list.append(item);
      }
    }

    const me = party.players.find((player) => player.playerId === this.readPlayerId());
    const ready = this.layout?.querySelector('#mm-lobby-ready') as HTMLButtonElement | null;
    if (ready) {
      const isReady = me?.ready === true;
      ready.dataset.ready = String(isReady);
      ready.textContent = isReady ? 'Unready' : 'Ready';
      ready.disabled = party.status !== 'OPEN';
    }

    const start = this.layout?.querySelector('#mm-lobby-start') as HTMLButtonElement | null;
    if (start) {
      const isHost = party.hostPlayerId === this.readPlayerId();
      start.hidden = !isHost;
      start.disabled = party.status !== 'OPEN';
    }

    const leave = this.layout?.querySelector('#mm-lobby-leave') as HTMLButtonElement | null;
    if (leave) {
      leave.disabled = party.status !== 'OPEN' && party.status !== 'LOCKING';
    }
  }

  private setLobbyView(inLobby: boolean): void {
    const idle = this.layout?.querySelector('#mm-lobby-idle') as HTMLElement | null;
    const active = this.layout?.querySelector('#mm-lobby-active') as HTMLElement | null;
    if (idle) {
      idle.hidden = inLobby;
    }
    if (active) {
      active.hidden = !inLobby;
    }
  }

  private async copyLobbyId(): Promise<void> {
    const partyId = this.matchmaking.party?.partyId;
    if (!partyId) {
      return;
    }
    try {
      await navigator.clipboard.writeText(partyId);
      this.log('Party id copied');
    } catch {
      this.log(`Copy failed — party id is ${partyId}`, 'warn');
    }
  }

  private readAutoStart(): boolean {
    const input = this.layout?.querySelector('#mm-lobby-autostart') as HTMLInputElement | null;
    return input?.checked !== false;
  }

  private readLobbySize(): number {
    const input = this.layout?.querySelector('#mm-lobby-size') as HTMLInputElement | null;
    const value = Number(input?.value);
    return Number.isFinite(value) && value >= 1 ? Math.floor(value) : 2;
  }

  private setSearching(searching: boolean): void {
    const find = this.layout?.querySelector('#mm-find') as HTMLButtonElement | null;
    const cancel = this.layout?.querySelector('#mm-cancel') as HTMLButtonElement | null;
    const player = this.layout?.querySelector('#mm-player') as HTMLInputElement | null;
    const queue = this.layout?.querySelector('#mm-queue') as HTMLSelectElement | null;

    if (find) {
      find.disabled = searching || this.connected;
      find.textContent = this.connected ? 'Connected' : searching ? 'Searching…' : 'Find match';
    }
    if (cancel) {
      cancel.disabled = !searching;
    }
    if (player) {
      player.disabled = searching || this.connected;
    }
    if (queue) {
      queue.disabled = searching || this.connected;
    }

    const busy = searching || this.connected;
    for (const selector of [
      '#mm-lobby-create',
      '#mm-lobby-join',
      '#mm-lobby-size',
      '#mm-lobby-join-id',
      '#mm-lobby-autostart',
    ]) {
      const element = this.layout?.querySelector(selector) as
        | HTMLButtonElement
        | HTMLInputElement
        | null;
      if (element) {
        element.disabled = busy;
      }
    }
  }

  private updateAcceptanceUi(ticket: ENGINE.MatchmakingTicket): void {
    const panel = this.layout?.querySelector('#mm-accept') as HTMLElement | null;
    if (!panel) {
      return;
    }

    if (ticket.status !== 'REQUIRES_ACCEPTANCE') {
      this.hideAcceptanceUi();
      return;
    }

    panel.hidden = false;
    const me = ticket.players.find((player) => player.playerId === this.readPlayerId());
    const alreadyAccepted = me?.accepted === true;
    const acceptedCount = ticket.players.filter((p) => p.accepted === true).length;
    const copy = alreadyAccepted
      ? `Accepted (${String(acceptedCount)}/${String(ticket.players.length)}) — waiting for the rest`
      : `Match found (${String(acceptedCount)}/${String(ticket.players.length)} accepted)`;
    this.setText('#mm-accept-copy', copy);
    this.setAcceptanceBusy(this.responding || alreadyAccepted);
  }

  private hideAcceptanceUi(): void {
    const panel = this.layout?.querySelector('#mm-accept') as HTMLElement | null;
    if (panel) {
      panel.hidden = true;
    }
    this.setAcceptanceBusy(false);
  }

  private setAcceptanceBusy(busy: boolean): void {
    const yes = this.layout?.querySelector('#mm-yes') as HTMLButtonElement | null;
    const no = this.layout?.querySelector('#mm-no') as HTMLButtonElement | null;
    if (yes) {
      yes.disabled = busy;
    }
    if (no) {
      no.disabled = busy;
    }
  }

  private setStatus(status: ENGINE.MatchmakingTicketStatus | 'idle'): void {
    this.setText('#mm-status', status);
  }

  private setText(selector: string, value: string): void {
    const element = this.layout?.querySelector(selector);
    if (element) {
      element.textContent = value;
    }
  }

  private log(message: string, kind: 'info' | 'ok' | 'warn' | 'error' = 'info'): void {
    const list = this.layout?.querySelector('#mm-log');
    if (!list) {
      return;
    }
    const item = document.createElement('li');
    item.className = kind;
    item.textContent = message;
    list.prepend(item);
    while (list.childElementCount > 40) {
      list.lastElementChild?.remove();
    }
  }

  private readPlayerId(): string {
    const input = this.layout?.querySelector('#mm-player') as HTMLInputElement | null;
    return input?.value.trim() ?? '';
  }

  private readQueueId(): string {
    const select = this.layout?.querySelector('#mm-queue') as HTMLSelectElement | null;
    return select?.value ?? 'solo-1v1';
  }

  public override destroy(): void {
    if (this.apiProbe !== null) {
      clearTimeout(this.apiProbe);
      this.apiProbe = null;
    }
    this.layout?.remove();
    this.layout = null;
    super.destroy();
  }
}

function describeError(error: unknown): string {
  if (error instanceof ENGINE.MatchmakingError) {
    return error.message;
  }
  return error instanceof Error ? error.message : String(error);
}

function isAborted(error: unknown): boolean {
  return error instanceof ENGINE.MatchmakingError && error.aborted;
}
