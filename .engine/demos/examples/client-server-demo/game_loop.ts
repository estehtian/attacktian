/**
 * Client-Server Demo - Object Tiers Showcase with Standalone Mode
 *
 * Demonstrates the client-server networking architecture with all object tiers:
 *
 * TIER 1 (replicated=false): Static non-replicated objects
 * - Walls, ground, decorations - exist on both server and client independently
 * - No network traffic, purely local
 * - Example: Gray walls around the arena
 *
 * TIER 2 (replicated=true, static): Static replicated objects
 * - Doors, switches, breakable objects - loaded from scene file on both sides
 * - Server adopts client's copy and syncs state updates
 * - Example: Interactive door that opens/closes, color-changing switch
 *
 * TIER 3 (replicated=true, dynamic): Dynamic spawned objects
 * - Projectiles, pickups, NPCs - fully replicated from server
 * - Server spawns, client receives and renders
 * - Example: Orange cubes (standalone), Green cubes (connected)
 *
 * Standalone Mode:
 * - Starts in standalone mode with local map loaded
 * - Purple cubes spawn locally without server connection
 * - Click "Connect to Server" button to join multiplayer
 * - Click "Disconnect" to return to standalone mode
 *
 * To test:
 * 1. Launch this demo in browser (starts in standalone mode with orange cubes)
 * 2. Optionally start demo server: pnpm run dev-demo-server
 * 3. Click "Connect to Server" button to join multiplayer (cubes are green)
 * 4. Click "Disconnect" to return to standalone mode (cubes are orange)
 * 5. Open multiple browser tabs to see multiple clients connect
 *
 * Controls:
 * - WASD: Move camera
 * - Mouse: Look around
 * - E: Interact with doors/switches (when near)
 * - Console command 'toggleconnectionstatus': Toggle connection overlay
 */

import * as ENGINE from '@gnsx/genesys.js';

import { Demo } from '../../launcher/demo-metadata.js';

// Register game classes for serialization
import './ClientServerDemoGameMode.js';
import './StandaloneGameMode.js';
import './InteractiveDoor.js';
import './InteractiveSwitch.js';
import './MovingCubeNode.js';
import './MovingCubeSpawner.js';
import './PlayerPawn.js';
import './PlayerPawnController.js';

//=================================================================================================
// Interactable Interface
//=================================================================================================

export { INTERACTABLE_TAG, isInteractable } from './IInteractable.js';
export type { IInteractable } from './IInteractable.js';

@Demo({ name: 'Client-Server Demo', color: '#00BCD4', assetFolder: 'demos/examples/client-server-demo' })
export class ClientServerDemo extends ENGINE.BaseGameLoop {
  private uiRoot: HTMLElement | null = null;
  private readonly topRightContainer: HTMLElement | null = null;
  private connectionButton: HTMLElement | null = null;

  constructor(container: HTMLElement, options: Partial<ENGINE.BaseGameLoopOptions> = {}) {
    const isServer = ENGINE.NetRuntime.isDedicatedServer();
    const fallbackScenePath = options.initialWorldPath ?? ENGINE.AssetPath.fromString(
      isServer
        ? '@project/client-server-demo.genesys-scene'
        : '@project/client-server-demo-standalone.genesys-scene'
    );
    super(container, {
      initialWorldPath: fallbackScenePath,
      ...options,
    });

    // Create a game-specific UI root element
    this.uiRoot = document.createElement('div');
    this.uiRoot.style.position = 'absolute';
    this.uiRoot.style.top = '0';
    this.uiRoot.style.left = '0';
    this.uiRoot.style.width = '100%';
    this.uiRoot.style.height = '100%';
    this.uiRoot.style.pointerEvents = 'none';
    this.container.appendChild(this.uiRoot);

    // Create top-right container for connection UI elements
    this.topRightContainer = document.createElement('div');
    this.topRightContainer.style.position = 'absolute';
    this.topRightContainer.style.top = '80px'; // Below connection status overlay
    this.topRightContainer.style.right = '10px';
    this.topRightContainer.style.display = 'flex';
    this.topRightContainer.style.flexDirection = 'column';
    this.topRightContainer.style.gap = '10px';
    this.topRightContainer.style.pointerEvents = 'none';
    this.topRightContainer.style.alignItems = 'flex-end';
    this.uiRoot.appendChild(this.topRightContainer);
  }

  protected override async preStart(): Promise<void> {
    // Show instructions
    this.showInstructions();

    // Create connection UI (client-side only)
    if (!ENGINE.NetRuntime.isDedicatedServer()) {
      this.createConnectionButton();
      this.createPlayerListUI();
    }
  }



  private showInstructions(): void {
    if (!this.uiRoot) return;

    const instructions = document.createElement('div');
    instructions.style.position = 'absolute';
    instructions.style.top = '50px';
    instructions.style.left = '10px';
    instructions.style.color = 'white';
    instructions.style.fontFamily = 'monospace';
    instructions.style.fontSize = '12px';
    instructions.style.backgroundColor = 'rgba(0, 0, 0, 0.8)';
    instructions.style.padding = '10px';
    instructions.style.borderRadius = '5px';
    instructions.style.pointerEvents = 'none';
    instructions.style.maxWidth = '320px';
    instructions.innerHTML = `
      <strong>Object Tiers Demo</strong><br>
      <br>
      <strong>Controls:</strong> WASD + Mouse, Press <strong>E</strong> to interact<br>
      <br>
      <strong style="color:#888">TIER 1 (none):</strong> Gray walls/pillars<br>
      - No replication, local only<br>
      <br>
      <strong style="color:#8B4513">TIER 2 (replace):</strong> Brown door, switch<br>
      - Server adopts client copy<br>
      - State synced via replication<br>
      - Switch has blue glow = node ref works!<br>
      - Press E near door/switch to toggle<br>
      <br>
      <strong style="color:#9c27b0">TIER 3 (standalone):</strong> Purple cubes<br>
      - Local spawning, no server<br>
      <strong style="color:#ff6600">TIER 3 (connected):</strong> Orange cubes<br>
      - Server spawns, client receives<br>
      - Full position replication<br>
      - New cube every 5s, dies after 60s<br>
      <br>
      <strong>Controls:</strong> WASD + Mouse<br>
      <strong>Server:</strong> pnpm run dev-demo-server<br>
    `;
    this.uiRoot.appendChild(instructions);
  }

  private playerListElement: HTMLElement | null = null;

  private createPlayerListUI(): void {
    if (!this.topRightContainer) return;

    // Create player list element
    this.playerListElement = document.createElement('div');
    this.playerListElement.style.color = 'white';
    this.playerListElement.style.fontFamily = 'monospace';
    this.playerListElement.style.fontSize = '12px';
    this.playerListElement.style.backgroundColor = 'rgba(0, 0, 0, 0.8)';
    this.playerListElement.style.padding = '10px';
    this.playerListElement.style.borderRadius = '5px';
    this.playerListElement.style.minWidth = '200px';
    this.playerListElement.style.border = '1px solid rgba(255, 255, 255, 0.2)';
    this.playerListElement.style.pointerEvents = 'none';

    const title = document.createElement('strong');
    title.textContent = 'Connected Players';
    this.playerListElement.appendChild(title);

    const contentDiv = document.createElement('div');
    contentDiv.id = 'player-list-content';
    contentDiv.style.marginTop = '5px';
    contentDiv.textContent = 'Loading...';
    this.playerListElement.appendChild(contentDiv);

    this.topRightContainer.appendChild(this.playerListElement);

    // Update player list every frame
    this.world.timerSystem.setInterval(() => {
      this.updatePlayerList();
    }, 0.5); // Update twice per second
  }

  // Update player list with textContent (not innerHTML) — Safe UI / XSS.
  // See genesys-multiplayer references/player-list-safe.md
  private updatePlayerList(): void {
    if (!this.playerListElement) return;

    const contentDiv = this.playerListElement.querySelector('#player-list-content');
    if (!contentDiv) return;

    // Get all PlayerInfo nodes from the world
    const playerInfoNodes = this.world.getNodes(ENGINE.PlayerInfo);

    contentDiv.replaceChildren();

    if (playerInfoNodes.length === 0) {
      const empty = document.createElement('span');
      empty.style.color = '#888';
      empty.textContent = 'No players connected';
      contentDiv.appendChild(empty);
      return;
    }

    // Get local client ID
    const localClientId = this.world.netWorld?.clientId;

    for (const playerInfo of playerInfoNodes) {
      const name = playerInfo.playerName || 'Unknown';
      const clientId = playerInfo.clientId;
      const shortId = clientId.toString();
      const isLocalPlayer = clientId === localClientId;

      const row = document.createElement('div');
      row.style.margin = '2px 0';
      row.style.padding = '3px';
      row.style.background = isLocalPlayer ? 'rgba(76, 175, 80, 0.2)' : 'rgba(255,255,255,0.1)';
      row.style.borderRadius = '3px';
      if (isLocalPlayer) {
        row.style.borderLeft = '3px solid #4CAF50';
      }

      const dot = document.createElement('span');
      dot.style.color = '#4CAF50';
      dot.textContent = '● ';
      row.appendChild(dot);

      const nameSpan = document.createElement('span');
      nameSpan.textContent = name;
      row.appendChild(nameSpan);

      if (isLocalPlayer) {
        const youSpan = document.createElement('span');
        youSpan.style.color = '#4CAF50';
        youSpan.style.fontWeight = 'bold';
        youSpan.style.fontSize = '10px';
        youSpan.textContent = ' [YOU]';
        row.appendChild(youSpan);
      }

      const idSpan = document.createElement('span');
      idSpan.style.color = '#888';
      idSpan.style.fontSize = '10px';
      idSpan.textContent = ` (${shortId})`;
      row.appendChild(idSpan);

      contentDiv.appendChild(row);
    }
  }

  private createConnectionButton(): void {
    if (!this.topRightContainer) return;

    this.connectionButton = document.createElement('button');
    this.connectionButton.style.padding = '10px 20px';
    this.connectionButton.style.fontSize = '14px';
    this.connectionButton.style.fontFamily = 'monospace';
    this.connectionButton.style.fontWeight = 'bold';
    this.connectionButton.style.border = 'none';
    this.connectionButton.style.borderRadius = '5px';
    this.connectionButton.style.cursor = 'pointer';
    this.connectionButton.style.pointerEvents = 'auto';
    this.connectionButton.style.width = '100%';
    this.updateConnectionButtonState();

    this.connectionButton.addEventListener('click', () => {
      if (this.isConnectedToServer()) {
        this.disconnectFromServer();
      } else {
        this.connectToServer(`ws://localhost:${ENGINE.DEFAULT_SERVER_PORT_MIN}`);
      }
    });

    this.topRightContainer.appendChild(this.connectionButton);
  }

  private updateConnectionButtonState(): void {
    if (!this.connectionButton) return;

    if (this.isConnectedToServer()) {
      this.connectionButton.textContent = 'Disconnect';
      this.connectionButton.style.backgroundColor = '#f44336';
      this.connectionButton.style.color = 'white';
    } else {
      this.connectionButton.textContent = 'Connect to Server';
      this.connectionButton.style.backgroundColor = '#4CAF50';
      this.connectionButton.style.color = 'white';
    }
  }

  protected override onConnectionEstablished(clientId: number): void {
    // Call parent to update connection status overlay
    super.onConnectionEstablished(clientId);

    // Update button state
    this.updateConnectionButtonState();
  }

  protected override onConnectionFailed(error: Error): void {
    // Call parent to update connection status overlay
    super.onConnectionFailed(error);

    console.error('[ClientServerDemo] Failed to connect to server:', error);
    alert('Failed to connect to server. Make sure the server is running on ws://localhost:7777');
  }

  protected override onConnectionClosed(): void {
    // Call parent to hide connection status overlay
    super.onConnectionClosed();

    // Update button state
    this.updateConnectionButtonState();
  }

  public override destroy(): void {
    // Clean up UI root
    if (this.uiRoot) {
      this.uiRoot.remove();
      this.uiRoot = null;
    }

    super.destroy();
  }
}
