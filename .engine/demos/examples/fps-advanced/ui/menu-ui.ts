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
    this.container.id = 'fps-menu-container';
    this.container.innerHTML = `
      <div class="fps-menu-content">
        <h1 class="fps-menu-title">Advanced FPS Demo</h1>
        <p class="fps-menu-subtitle">Eliminate all enemies to win!</p>
        <div class="fps-menu-buttons">
          <button id="start-game-btn" class="fps-menu-button fps-menu-button-primary">
            Start Game
          </button>
        </div>
        <div class="fps-menu-controls">
          <h3>Controls:</h3>
          <div class="controls-grid">
            <div class="control-item">
              <span class="key">WASD</span>
              <span class="action">Move</span>
            </div>
            <div class="control-item">
              <span class="key">Mouse</span>
              <span class="action">Look Around</span>
            </div>
            <div class="control-item">
              <span class="key">Left Click</span>
              <span class="action">Fire</span>
            </div>
            <div class="control-item">
              <span class="key">R</span>
              <span class="action">Reload</span>
            </div>
            <div class="control-item">
              <span class="key">1,2,3</span>
              <span class="action">Switch Weapons</span>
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
    const styleId = 'fps-menu-styles';
    if (document.getElementById(styleId)) {
      return; // Styles already added
    }

    this.styleElement = document.createElement('style');
    this.styleElement.id = styleId;
    this.styleElement.textContent = `
      #fps-menu-container {
        position: absolute;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        background: linear-gradient(135deg, rgba(0,0,0,0.9), rgba(20,20,40,0.9));
        display: flex;
        justify-content: center;
        align-items: center;
        z-index: 1000;
        backdrop-filter: blur(5px);
      }

      .fps-menu-content {
        background: rgba(30, 30, 50, 0.95);
        border: 2px solid rgba(100, 150, 255, 0.5);
        border-radius: 15px;
        padding: 40px;
        text-align: center;
        box-shadow: 0 10px 30px rgba(0,0,0,0.5);
        max-width: 500px;
        width: 90%;
      }

      .fps-menu-title {
        color: #ffffff;
        font-size: 2.5em;
        margin: 0 0 10px 0;
        text-shadow: 2px 2px 4px rgba(0,0,0,0.8);
        font-family: 'Arial', sans-serif;
        font-weight: bold;
      }

      .fps-menu-subtitle {
        color: #cccccc;
        font-size: 1.2em;
        margin: 0 0 30px 0;
        font-family: 'Arial', sans-serif;
      }

      .fps-menu-buttons {
        margin: 30px 0;
      }

      .fps-menu-button {
        background: linear-gradient(135deg, #4a90e2, #357abd);
        border: none;
        color: white;
        padding: 15px 30px;
        font-size: 1.2em;
        border-radius: 8px;
        cursor: pointer;
        transition: all 0.3s ease;
        font-family: 'Arial', sans-serif;
        font-weight: bold;
        text-transform: uppercase;
        letter-spacing: 1px;
      }

      .fps-menu-button:hover {
        background: linear-gradient(135deg, #5ba0f2, #4080cd);
        transform: translateY(-2px);
        box-shadow: 0 5px 15px rgba(74, 144, 226, 0.4);
      }

      .fps-menu-button:active {
        transform: translateY(0);
      }

      .fps-menu-controls {
        margin-top: 30px;
        text-align: left;
        border-top: 1px solid rgba(100, 150, 255, 0.3);
        padding-top: 20px;
      }

      .fps-menu-controls h3 {
        color: #ffffff;
        margin: 0 0 15px 0;
        font-family: 'Arial', sans-serif;
        text-align: center;
      }

      .controls-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
      }

      .control-item {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 5px 0;
      }

      .key {
        background: rgba(100, 150, 255, 0.2);
        color: #ffffff;
        padding: 4px 8px;
        border-radius: 4px;
        font-family: monospace;
        font-size: 0.9em;
        font-weight: bold;
      }

      .action {
        color: #cccccc;
        font-family: 'Arial', sans-serif;
        font-size: 0.9em;
      }
    `;

    document.head.appendChild(this.styleElement);
  }

  private setupEventListeners(): void {
    if (!this.container) return;

    const startButton = this.container.querySelector('#start-game-btn');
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