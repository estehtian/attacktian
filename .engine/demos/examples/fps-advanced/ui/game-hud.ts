import { UI_CONFIG } from '../const.js';

export class GameHUD {
  private container: HTMLElement | null = null;
  private styleElement: HTMLStyleElement | null = null;
  private gameTimeElement: HTMLElement | null = null;
  private killCountElement: HTMLElement | null = null;
  private updateInterval: number | null = null;

  constructor(private parent: HTMLElement) {
    this.createHUD();
    this.injectStyles();
  }

  private createHUD(): void {
    // Create main container
    this.container = document.createElement('div');
    this.container.id = 'game-hud';
    this.container.innerHTML = `
      <div class="hud-panel">
        <div class="hud-item">
          <div class="hud-label">Time</div>
          <div class="hud-value" id="game-time">00:00</div>
        </div>
        <div class="hud-item">
          <div class="hud-label">Enemies Killed</div>
          <div class="hud-value" id="kill-count">0</div>
        </div>
      </div>
    `;

    // Get references to elements we'll update
    this.gameTimeElement = this.container.querySelector('#game-time');
    this.killCountElement = this.container.querySelector('#kill-count');

    // Append to parent container instead of document.body
    this.parent.appendChild(this.container);
  }

  private injectStyles(): void {
    const styleId = 'game-hud-styles';
    if (document.getElementById(styleId)) return;

    this.styleElement = document.createElement('style');
    this.styleElement.id = styleId;
    this.styleElement.textContent = `
      #game-hud {
        /* Use absolute positioning instead of fixed to ensure the HUD fits within its parent container */
        position: absolute;
        top: 30px;
        left: 50%;
        transform: translateX(-50%);
        z-index: 1000;
        font-family: 'Courier New', monospace;
        user-select: none;
        pointer-events: none;
      }

      .hud-panel {
        background: rgba(0, 0, 0, 0.85);
        border: 3px solid #00ff00;
        border-radius: 12px;
        padding: 20px 30px;
        min-width: 300px;
        backdrop-filter: blur(8px);
        box-shadow: 
          0 0 30px rgba(0, 255, 0, 0.5),
          inset 0 0 20px rgba(0, 255, 0, 0.1);
        display: flex;
        gap: 40px;
        justify-content: center;
        align-items: center;
      }

      .hud-item {
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        margin: 0;
      }

      .hud-item:last-child {
        margin-bottom: 0;
      }

      .hud-label {
        color: #cccccc;
        font-size: 16px;
        font-weight: bold;
        text-transform: uppercase;
        letter-spacing: 2px;
        margin-bottom: 8px;
        text-shadow: 0 0 3px rgba(255, 255, 255, 0.3);
      }

      .hud-value {
        color: #00ff00;
        font-size: 24px;
        font-weight: bold;
        text-shadow: 
          0 0 10px rgba(0, 255, 0, 0.8),
          0 0 20px rgba(0, 255, 0, 0.4);
        min-width: 80px;
        text-align: center;
      }

      /* Pulse animation for kill count updates */
      .hud-value.updated {
        animation: pulse 0.3s ease-in-out;
      }

      @keyframes pulse {
        0% { transform: scale(1); color: #00ff00; }
        50% { transform: scale(1.1); color: #ffff00; }
        100% { transform: scale(1); color: #00ff00; }
      }

      /* Responsive design for smaller screens */
      @media (max-width: 768px) {
        #game-hud {
          top: 15px;
          left: 50%;
          transform: translateX(-50%);
        }
        
        .hud-panel {
          padding: 15px 20px;
          min-width: 250px;
          gap: 25px;
        }
        
        .hud-label {
          font-size: 14px;
          letter-spacing: 1px;
        }
        
        .hud-value {
          font-size: 20px;
          min-width: 60px;
        }
      }
    `;

    document.head.appendChild(this.styleElement);
  }

  public setVisible(visible: boolean): void {
    if (this.container) {
      this.container.style.display = visible ? 'block' : 'none';
    }

    if (visible) {
      this.startUpdating();
    } else {
      this.stopUpdating();
    }
  }

  public updateGameTime(timeInSeconds: number): void {
    if (!this.gameTimeElement) return;

    const minutes = Math.floor(timeInSeconds / 60);
    const seconds = Math.floor(timeInSeconds % 60);
    const formattedTime = `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;

    this.gameTimeElement.textContent = formattedTime;
  }

  public updateKillCount(kills: number, total: number): void {
    if (!this.killCountElement) return;

    this.killCountElement.textContent = `${kills}/${total}`;

    // Add pulse animation on update
    this.killCountElement.classList.add('updated');
    setTimeout(() => {
      this.killCountElement?.classList.remove('updated');
    }, 300);
  }

  private startUpdating(): void {
    // We'll update the time display every second when visible
    if (this.updateInterval !== null) return;

    this.updateInterval = window.setInterval(() => {
      // The actual time update will be handled by the game mode
      // This is just to ensure smooth updates
    }, UI_CONFIG.HEALTH_UPDATE_INTERVAL);
  }

  private stopUpdating(): void {
    if (this.updateInterval !== null) {
      clearInterval(this.updateInterval);
      this.updateInterval = null;
    }
  }

  public destroy(): void {
    this.stopUpdating();

    this.container?.remove();
    this.container = null;

    this.styleElement?.remove();
    this.styleElement = null;

    this.gameTimeElement = null;
    this.killCountElement = null;
  }
}