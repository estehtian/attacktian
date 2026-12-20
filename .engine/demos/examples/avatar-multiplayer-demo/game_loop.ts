/**
 * Avatar Multiplayer Demo — the same avatar service as the single-player Avatar demo, but with
 * several players in one world, each wearing their own look.
 *
 * What it shows:
 * - The look travels as an **id**, never as geometry. You pick a preset before connecting, it
 *   rides along in the join handshake as `JoinParams.avatarId`, the server validates it against
 *   the avatar service, stores it on `PlayerInfo.avatarId`, and writes it onto the pawn's
 *   `AvatarAppearanceNode`. Every peer composes the meshes locally from that replicated id.
 * - Remote players exist at all because player nodes come from the `PlayerSpawner` placed in the
 *   scene, not from `world.add()`.
 *
 * To test:
 * 1. Start the server: pnpm run dev-avatar-multiplayer-server
 * 2. Launch this demo in two browser tabs
 * 3. Pick a different preset in each tab, then press Connect
 * 4. Each tab should show both characters, each with the look its own tab chose
 *
 * Controls: WASD + Mouse.
 */

import * as ENGINE from '@gnsx/genesys.js';

import { Demo } from '../../launcher/demo-metadata.js';

import { AvatarMultiplayerGameMode } from './AvatarMultiplayerGameMode.js';

const PLAYER_LIST_REFRESH_MS = 500;

/** False on the dedicated server and in headless clients, which run the same code without a DOM. */
function hasDom(): boolean {
  return typeof document !== 'undefined';
}

@Demo({
  name: 'Avatar Multiplayer',
  color: '#7E57C2',
  assetFolder: 'demos/examples/avatar-multiplayer-demo',
})
export class AvatarMultiplayerDemo extends ENGINE.BaseGameLoop {
  private uiRoot: HTMLElement | null = null;
  private presetSelect: HTMLSelectElement | null = null;
  private connectionButton: HTMLButtonElement | null = null;
  private playerListContent: HTMLElement | null = null;
  private playerListTimer: ReturnType<typeof setInterval> | null = null;

  constructor(container: HTMLElement, options: Partial<ENGINE.BaseGameLoopOptions> = {}) {
    super(container, {
      initialWorldPath: ENGINE.AssetPath.fromString('@project/avatar-multiplayer.genesys-scene'),
      defaultGameModeClass: AvatarMultiplayerGameMode,
      ...options,
    });

    if (!hasDom()) {
      return;
    }

    this.uiRoot = document.createElement('div');
    Object.assign(this.uiRoot.style, {
      position: 'absolute',
      // Below the connection status overlay.
      top: '80px',
      right: '10px',
      display: 'flex',
      flexDirection: 'column',
      gap: '10px',
      alignItems: 'stretch',
      width: '260px',
      pointerEvents: 'none',
    });
    this.container.appendChild(this.uiRoot);
  }

  protected override async preStart(): Promise<void> {
    if (!hasDom()) {
      return;
    }

    this.showInstructions();
    await this.createPresetPicker();
    this.createConnectionButton();
    this.createPlayerList();
  }

  /**
   * Presets come from the local avatar service, which the server also consults when validating
   * the requested id — a look only this client knows about is rejected and falls back to the
   * default.
   */
  private async createPresetPicker(): Promise<void> {
    if (!this.uiRoot) return;

    const descriptions = await ENGINE.getAvatarService().listAvatarDescriptions();

    const panel = this.createPanel();

    const label = document.createElement('div');
    label.textContent = 'Your look (sent at join)';
    label.style.marginBottom = '5px';
    panel.appendChild(label);

    this.presetSelect = document.createElement('select');
    Object.assign(this.presetSelect.style, {
      width: '100%',
      fontFamily: 'monospace',
      fontSize: '12px',
      padding: '4px',
      pointerEvents: 'auto',
    });
    for (const description of descriptions) {
      const option = document.createElement('option');
      option.value = description.id;
      option.textContent = description.displayName || description.id;
      this.presetSelect.appendChild(option);
    }
    panel.appendChild(this.presetSelect);

    const hint = document.createElement('div');
    hint.style.color = '#888';
    hint.style.fontSize = '10px';
    hint.style.marginTop = '5px';
    hint.textContent = 'Locked in on connect — disconnect to change it.';
    panel.appendChild(hint);

    this.uiRoot.appendChild(panel);
  }

  private createConnectionButton(): void {
    if (!this.uiRoot) return;

    this.connectionButton = document.createElement('button');
    Object.assign(this.connectionButton.style, {
      padding: '10px 20px',
      fontSize: '14px',
      fontFamily: 'monospace',
      fontWeight: 'bold',
      border: 'none',
      borderRadius: '5px',
      cursor: 'pointer',
      pointerEvents: 'auto',
      color: 'white',
    });
    this.updateConnectionButtonState();

    this.connectionButton.addEventListener('click', () => {
      if (this.isConnectedToServer()) {
        void this.disconnectFromServer();
        return;
      }
      void this.connectToServer(
        `ws://localhost:${ENGINE.DEFAULT_SERVER_PORT_MIN}`,
        { avatarId: this.presetSelect?.value ?? '' },
      );
    });

    this.uiRoot.appendChild(this.connectionButton);
  }

  private createPlayerList(): void {
    if (!this.uiRoot) return;

    const panel = this.createPanel();

    const title = document.createElement('strong');
    title.textContent = 'Players';
    panel.appendChild(title);

    this.playerListContent = document.createElement('div');
    this.playerListContent.style.marginTop = '5px';
    panel.appendChild(this.playerListContent);

    this.uiRoot.appendChild(panel);

    // Driven off a plain interval rather than the world timer system: connecting replaces the
    // world, which would take the timer with it.
    this.playerListTimer = setInterval(() => this.updatePlayerList(), PLAYER_LIST_REFRESH_MS);
    this.updatePlayerList();
  }

  /** Populated with `textContent`, never `innerHTML` — player names are remote input. */
  private updatePlayerList(): void {
    const content = this.playerListContent;
    if (!content) return;

    const playerInfos = this.world?.getNodes(ENGINE.PlayerInfo) ?? [];
    content.replaceChildren();

    if (playerInfos.length === 0) {
      const empty = document.createElement('span');
      empty.style.color = '#888';
      empty.textContent = 'No players yet';
      content.appendChild(empty);
      return;
    }

    const localClientId = this.world?.netWorld?.clientId;
    for (const playerInfo of playerInfos) {
      const isLocalPlayer = playerInfo.clientId === localClientId;

      const row = document.createElement('div');
      Object.assign(row.style, {
        margin: '2px 0',
        padding: '3px',
        borderRadius: '3px',
        background: isLocalPlayer ? 'rgba(126, 87, 194, 0.25)' : 'rgba(255, 255, 255, 0.1)',
      });

      const name = document.createElement('span');
      name.textContent = playerInfo.playerName || `Player_${playerInfo.clientId}`;
      row.appendChild(name);

      if (isLocalPlayer) {
        const you = document.createElement('span');
        you.style.color = '#B39DDB';
        you.style.fontWeight = 'bold';
        you.textContent = ' [YOU]';
        row.appendChild(you);
      }

      const look = document.createElement('div');
      look.style.color = '#888';
      look.style.fontSize = '10px';
      look.textContent = playerInfo.avatarId || '(default look)';
      row.appendChild(look);

      content.appendChild(row);
    }
  }

  private showInstructions(): void {
    if (!this.uiRoot) return;

    const panel = this.createPanel();
    panel.style.fontSize = '11px';

    const lines = [
      ['Avatar Multiplayer', true],
      ['Pick a look, then Connect.', false],
      ['Open a second tab with another look to see', false],
      ['both characters in each tab.', false],
      ['Server: pnpm run dev-avatar-multiplayer-server', false],
      ['Controls: WASD + Mouse', false],
    ] as const;

    for (const [text, strong] of lines) {
      const line = document.createElement(strong ? 'strong' : 'div');
      line.textContent = text;
      panel.appendChild(line);
    }

    this.uiRoot.appendChild(panel);
  }

  private createPanel(): HTMLDivElement {
    const panel = document.createElement('div');
    Object.assign(panel.style, {
      color: 'white',
      fontFamily: 'monospace',
      fontSize: '12px',
      backgroundColor: 'rgba(0, 0, 0, 0.8)',
      padding: '10px',
      borderRadius: '5px',
      border: '1px solid rgba(255, 255, 255, 0.2)',
      pointerEvents: 'none',
    });
    return panel;
  }

  private updateConnectionButtonState(): void {
    if (!this.connectionButton) return;

    const connected = this.isConnectedToServer();
    this.connectionButton.textContent = connected ? 'Disconnect' : 'Connect';
    this.connectionButton.style.backgroundColor = connected ? '#f44336' : '#7E57C2';
    if (this.presetSelect) {
      this.presetSelect.disabled = connected;
    }
  }

  protected override onConnectionEstablished(clientId: number): void {
    super.onConnectionEstablished(clientId);
    this.updateConnectionButtonState();
  }

  protected override onConnectionFailed(error: Error): void {
    super.onConnectionFailed(error);
    console.error('[AvatarMultiplayerDemo] Failed to connect:', error);
    this.updateConnectionButtonState();
  }

  protected override onConnectionClosed(): void {
    super.onConnectionClosed();
    this.updateConnectionButtonState();
  }

  public override destroy(): void {
    if (this.playerListTimer !== null) {
      clearInterval(this.playerListTimer);
      this.playerListTimer = null;
    }
    this.uiRoot?.remove();
    this.uiRoot = null;

    super.destroy();
  }
}
