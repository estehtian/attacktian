import { UI_CONFIG } from '../const.js';

export class GameHUD {
  private container: HTMLElement | null = null;
  private styleElement: HTMLStyleElement | null = null;
  private gameTimeElement: HTMLElement | null = null;
  private progressElement: HTMLElement | null = null;
  private healthValueElement: HTMLElement | null = null;
  private healthBarElement: HTMLElement | null = null;
  private updateInterval: number | null = null;
  private targetSections: number = 10; // Default value

  constructor(private parent: HTMLElement, targetSections: number = 10) {
    this.targetSections = targetSections;
    this.createHUD();
    this.injectStyles();
  }

  private createHUD(): void {
    // Create main container
    this.container = document.createElement('div');
    this.container.id = 'sidescroller-game-hud';
    this.container.innerHTML = `
      <div class="sidescroller-hud-panel">
        <div class="sidescroller-hud-item">
          <div class="sidescroller-hud-label">Health</div>
          <div class="sidescroller-hud-value" id="health-value">100 / 100</div>
          <div class="sidescroller-hud-health-bar">
            <div class="sidescroller-hud-health-fill" id="health-fill"></div>
          </div>
        </div>
        <div class="sidescroller-hud-item">
          <div class="sidescroller-hud-label">Time</div>
          <div class="sidescroller-hud-value" id="game-time">00:00</div>
        </div>
        <div class="sidescroller-hud-item">
          <div class="sidescroller-hud-label">Progress</div>
          <div class="sidescroller-hud-value" id="progress-count">0 / 0 Sections</div>
        </div>
      </div>
    `;

    // Get references to elements we'll update
    this.gameTimeElement = this.container.querySelector('#game-time');
    this.progressElement = this.container.querySelector('#progress-count');
    this.healthValueElement = this.container.querySelector('#health-value');
    this.healthBarElement = this.container.querySelector('#health-fill');

    if (this.progressElement) {
      this.progressElement.textContent = `0 / ${this.targetSections} Sections`;
    }

    // Append to body but keep hidden initially
    this.parent.appendChild(this.container);
  }

  private injectStyles(): void {
    const styleId = 'sidescroller-game-hud-styles';
    if (document.getElementById(styleId)) return;

    this.styleElement = document.createElement('style');
    this.styleElement.id = styleId;
    this.styleElement.textContent = `
      #sidescroller-game-hud {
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

      .sidescroller-hud-panel {
        background: rgba(0, 0, 0, 0.85);
        border: 3px solid #4CAF50;
        border-radius: 12px;
        padding: 20px 30px;
        min-width: 400px;
        backdrop-filter: blur(8px);
        box-shadow: 
          0 0 30px rgba(76, 175, 80, 0.5),
          inset 0 0 20px rgba(76, 175, 80, 0.1);
        display: flex;
        gap: 40px;
        justify-content: center;
        align-items: center;
      }

      .sidescroller-hud-item {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 8px;
      }

      .sidescroller-hud-label {
        color: #81C784;
        font-size: 0.9em;
        text-transform: uppercase;
        letter-spacing: 1px;
        font-weight: bold;
      }

      .sidescroller-hud-value {
        color: #4CAF50;
        font-size: 1.4em;
        font-weight: bold;
        text-shadow: 0 0 10px rgba(76, 175, 80, 0.8);
        min-width: 80px;
        text-align: center;
      }

      .sidescroller-hud-progress-bar {
        width: 200px;
        height: 8px;
        background: rgba(76, 175, 80, 0.2);
        border-radius: 4px;
        overflow: hidden;
        margin-top: 5px;
      }

      .sidescroller-hud-progress-fill {
        height: 100%;
        background: linear-gradient(90deg, #4CAF50, #66BB6A);
        border-radius: 4px;
        transition: width 0.3s ease;
        box-shadow: 0 0 10px rgba(76, 175, 80, 0.6);
      }

      .sidescroller-hud-health-bar {
        width: 120px;
        height: 12px;
        background: rgba(255, 255, 255, 0.2);
        border: 2px solid #4CAF50;
        border-radius: 6px;
        overflow: hidden;
        margin-top: 5px;
      }

      .sidescroller-hud-health-fill {
        height: 100%;
        background: linear-gradient(90deg, #f44336, #ff9800, #4caf50);
        border-radius: 4px;
        transition: width 0.3s ease;
        width: 100%;
        box-shadow: 0 0 10px rgba(76, 175, 80, 0.6);
      }

      /* Health value color changes based on health level */
      .sidescroller-hud-health-critical .sidescroller-hud-value {
        color: #f44336;
        text-shadow: 0 0 10px rgba(244, 67, 54, 0.8);
      }

      .sidescroller-hud-health-warning .sidescroller-hud-value {
        color: #ff9800;
        text-shadow: 0 0 10px rgba(255, 152, 0, 0.8);
      }
    `;

    document.head.appendChild(this.styleElement);
  }

  public setVisible(visible: boolean): void {
    if (this.container) {
      this.container.style.display = visible ? 'block' : 'none';
    }

    if (!visible) {
      this.stopAutoUpdate();
    }
  }

  public updateProgress(completed: number, total: number = this.targetSections): void {
    if (this.progressElement) {
      this.progressElement.textContent = `${completed} / ${total} Sections`;
    }
  }

  public updateHealth(currentHealth: number, maxHealth: number): void {
    if (this.healthValueElement && this.healthBarElement) {
      // Update text
      this.healthValueElement.textContent = `${Math.round(currentHealth)} / ${Math.round(maxHealth)}`;

      // Update health bar width
      const healthPercentage = (currentHealth / maxHealth) * 100;
      this.healthBarElement.style.width = `${healthPercentage}%`;

      // Update health item class for color changes
      const healthItem = this.healthValueElement.closest('.sidescroller-hud-item');
      if (healthItem) {
        healthItem.classList.remove('sidescroller-hud-health-critical', 'sidescroller-hud-health-warning');

        if (healthPercentage <= 25) {
          healthItem.classList.add('sidescroller-hud-health-critical');
        } else if (healthPercentage <= 50) {
          healthItem.classList.add('sidescroller-hud-health-warning');
        }
      }
    }
  }

  public updateTime(timeInSeconds: number): void {
    if (this.gameTimeElement) {
      const minutes = Math.floor(timeInSeconds / 60);
      const seconds = Math.floor(timeInSeconds % 60);
      this.gameTimeElement.textContent = `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
    }
  }

  public startAutoUpdate(gameStartTime: number): void {
    if (this.updateInterval) {
      clearInterval(this.updateInterval);
    }

    this.updateInterval = window.setInterval(() => {
      const currentTime = Date.now();
      const elapsedTime = (currentTime - gameStartTime) / 1000;
      this.updateTime(elapsedTime);
    }, UI_CONFIG.HUD_UPDATE_INTERVAL); // Update every 100ms for smooth time display
  }

  public stopAutoUpdate(): void {
    if (this.updateInterval) {
      clearInterval(this.updateInterval);
      this.updateInterval = null;
    }
  }

  public destroy(): void {
    this.stopAutoUpdate();

    this.container?.remove();
    this.container = null;

    this.styleElement?.remove();
    this.styleElement = null;
  }
}
