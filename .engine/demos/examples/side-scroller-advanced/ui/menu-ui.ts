import * as ENGINE from '@gnsx/genesys.js';

export class MenuUI {
  // Event delegate for when the start game button is clicked
  public readonly onStartGame = new ENGINE.Delegate<[], void>();

  private container: HTMLElement | null = null;
  private styleElement: HTMLStyleElement | null = null;

  constructor(private parent: HTMLElement) {
    this.createMenuHTML();
  }

  private createMenuHTML(): void {
    // Create the main container
    this.container = document.createElement('div');
    this.container.id = 'sidescroller-menu-container';
    this.container.innerHTML = `
      <div class="sidescroller-menu-content">
        <h1 class="sidescroller-menu-title">Advanced Side Scroller</h1>
        <p class="sidescroller-menu-subtitle">Complete 10 platform sections to win!</p>
        <div class="sidescroller-menu-buttons">
          <button id="start-game-btn" class="sidescroller-menu-button sidescroller-menu-button-primary">
            Start Game
          </button>
        </div>
        <div class="sidescroller-menu-controls">
          <h3>Controls:</h3>
          <div class="controls-grid">
            <div class="control-item">
              <span class="key">A/D</span>
              <span class="action">Move Left/Right</span>
            </div>
            <div class="control-item">
              <span class="key">Arrow Keys</span>
              <span class="action">Move Left/Right</span>
            </div>
            <div class="control-item">
              <span class="key">Space/W</span>
              <span class="action">Jump (Double Jump)</span>
            </div>
            <div class="control-item">
              <span class="key">V</span>
              <span class="action">Toggle Debug View</span>
            </div>
          </div>
        </div>
      </div>
    `;

    // Add CSS styles
    this.addStyles();

    // Set up event listeners
    this.setupEventListeners();

    // Initially hidden
    this.container.style.display = 'none';

    this.parent.appendChild(this.container);
  }

  private addStyles(): void {
    const styleId = 'sidescroller-menu-styles';
    if (document.getElementById(styleId)) {
      return; // Styles already added
    }

    this.styleElement = document.createElement('style');
    this.styleElement.id = styleId;
    this.styleElement.textContent = `
      #sidescroller-menu-container {
        position: absolute;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        background: linear-gradient(135deg, rgba(0,40,0,0.9), rgba(20,60,20,0.9));
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 10000;
        font-family: 'Arial', sans-serif;
      }

      .sidescroller-menu-content {
        background: rgba(0, 0, 0, 0.8);
        border: 3px solid #4CAF50;
        border-radius: 20px;
        padding: 40px;
        max-width: 600px;
        text-align: center;
        box-shadow: 0 0 40px rgba(76, 175, 80, 0.5);
        backdrop-filter: blur(10px);
      }

      .sidescroller-menu-title {
        color: #4CAF50;
        font-size: 3em;
        margin: 0 0 10px 0;
        text-shadow: 0 0 20px rgba(76, 175, 80, 0.8);
        font-weight: bold;
      }

      .sidescroller-menu-subtitle {
        color: #81C784;
        font-size: 1.2em;
        margin: 0 0 30px 0;
        opacity: 0.9;
      }

      .sidescroller-menu-buttons {
        margin: 30px 0;
      }

      .sidescroller-menu-button {
        background: linear-gradient(45deg, #4CAF50, #66BB6A);
        color: white;
        border: none;
        padding: 15px 40px;
        font-size: 1.3em;
        border-radius: 10px;
        cursor: pointer;
        transition: all 0.3s ease;
        text-transform: uppercase;
        font-weight: bold;
        letter-spacing: 1px;
        box-shadow: 0 4px 15px rgba(76, 175, 80, 0.3);
      }

      .sidescroller-menu-button:hover {
        background: linear-gradient(45deg, #66BB6A, #81C784);
        transform: translateY(-2px);
        box-shadow: 0 6px 20px rgba(76, 175, 80, 0.5);
      }

      .sidescroller-menu-button:active {
        transform: translateY(0);
      }

      .sidescroller-menu-controls {
        margin-top: 30px;
        text-align: left;
        max-width: 400px;
        margin-left: auto;
        margin-right: auto;
      }

      .sidescroller-menu-controls h3 {
        color: #4CAF50;
        text-align: center;
        margin-bottom: 20px;
        font-size: 1.5em;
      }

      .controls-grid {
        display: grid;
        grid-template-columns: 1fr;
        gap: 10px;
      }

      .control-item {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 8px 15px;
        background: rgba(76, 175, 80, 0.1);
        border-radius: 8px;
        border: 1px solid rgba(76, 175, 80, 0.3);
      }

      .key {
        background: #4CAF50;
        color: white;
        padding: 4px 12px;
        border-radius: 6px;
        font-weight: bold;
        font-family: 'Courier New', monospace;
        font-size: 0.9em;
      }

      .action {
        color: #C8E6C9;
        font-weight: 500;
      }
    `;

    document.head.appendChild(this.styleElement);
  }

  private setupEventListeners(): void {
    if (!this.container) return;

    const startButton = this.container.querySelector('#start-game-btn') as HTMLButtonElement;
    if (startButton) {
      startButton.addEventListener('click', () => {
        this.onStartGame.invoke();
      });
    }
  }

  public setVisible(visible: boolean): void {
    if (this.container) {
      this.container.style.display = visible ? 'flex' : 'none';
    }
  }

  public destroy(): void {
    this.container?.remove();
    this.container = null;

    this.styleElement?.remove();
    this.styleElement = null;
  }
}
