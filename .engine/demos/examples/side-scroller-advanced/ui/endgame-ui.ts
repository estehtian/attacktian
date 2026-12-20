import * as ENGINE from '@gnsx/genesys.js';

export class EndGameUI {
  private container: HTMLElement | null = null;
  private styleElement: HTMLStyleElement | null = null;
  private targetSections: number = 10; // Default value

  // Event delegates for user actions
  public onPlayAgain: ENGINE.Delegate<[], void> = new ENGINE.Delegate();
  public onBackToMenu: ENGINE.Delegate<[], void> = new ENGINE.Delegate();

  constructor(private parent: HTMLElement, targetSections: number = 10) {
    this.targetSections = targetSections;
    this.createEndGameHTML();
  }

  private createEndGameHTML(): void {
    // Create the main container
    this.container = document.createElement('div');
    this.container.id = 'sidescroller-endgame-container';
    this.container.innerHTML = `
      <div class="sidescroller-endgame-content">
        <div class="sidescroller-endgame-header">
          <h1 class="sidescroller-endgame-title">🎉 CONGRATULATIONS! 🎉</h1>
          <p class="sidescroller-endgame-subtitle" id="endgame-subtitle"></p>
        </div>
        
        <div class="sidescroller-endgame-stats">
          <div class="stat-item">
            <div class="stat-label">Time Completed</div>
            <div class="stat-value" id="final-time">--:--</div>
          </div>
          <div class="stat-item">
            <div class="stat-label">Sections Completed</div>
            <div class="stat-value" id="final-progress"></div>
          </div>
        </div>

        <div class="sidescroller-endgame-buttons">
          <button id="play-again-btn" class="sidescroller-endgame-button sidescroller-endgame-button-primary">
            Play Again
          </button>
          <button id="back-to-menu-btn" class="sidescroller-endgame-button sidescroller-endgame-button-secondary">
            Back to Menu
          </button>
        </div>
      </div>
    `;

    const subtitle = this.container.querySelector('#endgame-subtitle');
    if (subtitle) {
      subtitle.textContent = `You completed all ${this.targetSections} platform sections!`;
    }
    const finalProgress = this.container.querySelector('#final-progress');
    if (finalProgress) {
      finalProgress.textContent = `${this.targetSections} / ${this.targetSections}`;
    }

    // Add CSS styles
    this.addStyles();

    // Set up event listeners
    this.setupEventListeners();

    // Initially hidden
    this.container.style.display = 'none';
  }

  private addStyles(): void {
    const styleId = 'sidescroller-endgame-styles';
    if (document.getElementById(styleId)) {
      return; // Styles already added
    }

    this.styleElement = document.createElement('style');
    this.styleElement.id = styleId;
    this.styleElement.textContent = `
      #sidescroller-endgame-container {
        position: absolute;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        background: linear-gradient(135deg, rgba(0,60,0,0.95), rgba(40,100,40,0.95));
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 10000;
        font-family: 'Arial', sans-serif;
        backdrop-filter: blur(5px);
      }

      .sidescroller-endgame-content {
        background: rgba(0, 0, 0, 0.9);
        border: 4px solid #4CAF50;
        border-radius: 25px;
        padding: 50px;
        max-width: 700px;
        text-align: center;
        box-shadow: 
          0 0 50px rgba(76, 175, 80, 0.7),
          inset 0 0 30px rgba(76, 175, 80, 0.1);
        backdrop-filter: blur(15px);
        animation: slideInUp 0.6s ease-out;
      }

      @keyframes slideInUp {
        from {
          opacity: 0;
          transform: translateY(50px) scale(0.9);
        }
        to {
          opacity: 1;
          transform: translateY(0) scale(1);
        }
      }

      .sidescroller-endgame-header {
        margin-bottom: 40px;
      }

      .sidescroller-endgame-title {
        color: #4CAF50;
        font-size: 3.5em;
        margin: 0 0 15px 0;
        text-shadow: 0 0 30px rgba(76, 175, 80, 0.8);
        font-weight: bold;
        animation: glow 2s ease-in-out infinite alternate;
      }

      @keyframes glow {
        from {
          text-shadow: 0 0 30px rgba(76, 175, 80, 0.8);
        }
        to {
          text-shadow: 0 0 50px rgba(76, 175, 80, 1);
        }
      }

      .sidescroller-endgame-subtitle {
        color: #81C784;
        font-size: 1.4em;
        margin: 0;
        opacity: 0.9;
      }

      .sidescroller-endgame-stats {
        background: rgba(76, 175, 80, 0.1);
        border: 2px solid rgba(76, 175, 80, 0.3);
        border-radius: 15px;
        padding: 30px;
        margin: 30px 0;
        display: flex;
        justify-content: space-around;
        gap: 40px;
      }

      .stat-item {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 10px;
      }

      .stat-label {
        color: #81C784;
        font-size: 1.1em;
        text-transform: uppercase;
        letter-spacing: 1px;
        font-weight: bold;
      }

      .stat-value {
        color: #4CAF50;
        font-size: 2.2em;
        font-weight: bold;
        text-shadow: 0 0 15px rgba(76, 175, 80, 0.8);
        font-family: 'Courier New', monospace;
      }

      .sidescroller-endgame-buttons {
        display: flex;
        gap: 20px;
        justify-content: center;
        margin-top: 40px;
      }

      .sidescroller-endgame-button {
        padding: 15px 35px;
        font-size: 1.2em;
        border: none;
        border-radius: 12px;
        cursor: pointer;
        transition: all 0.3s ease;
        text-transform: uppercase;
        font-weight: bold;
        letter-spacing: 1px;
        min-width: 160px;
      }

      .sidescroller-endgame-button-primary {
        background: linear-gradient(45deg, #4CAF50, #66BB6A);
        color: white;
        box-shadow: 0 4px 20px rgba(76, 175, 80, 0.4);
      }

      .sidescroller-endgame-button-primary:hover {
        background: linear-gradient(45deg, #66BB6A, #81C784);
        transform: translateY(-3px);
        box-shadow: 0 6px 25px rgba(76, 175, 80, 0.6);
      }

      .sidescroller-endgame-button-secondary {
        background: rgba(76, 175, 80, 0.2);
        color: #4CAF50;
        border: 2px solid #4CAF50;
        box-shadow: 0 4px 15px rgba(76, 175, 80, 0.2);
      }

      .sidescroller-endgame-button-secondary:hover {
        background: rgba(76, 175, 80, 0.3);
        transform: translateY(-3px);
        box-shadow: 0 6px 20px rgba(76, 175, 80, 0.4);
      }

      .sidescroller-endgame-button:active {
        transform: translateY(0);
      }
    `;

    document.head.appendChild(this.styleElement);
  }

  private setupEventListeners(): void {
    if (!this.container) return;

    const playAgainButton = this.container.querySelector('#play-again-btn') as HTMLButtonElement;
    const backToMenuButton = this.container.querySelector('#back-to-menu-btn') as HTMLButtonElement;

    if (playAgainButton) {
      playAgainButton.addEventListener('click', () => {
        this.onPlayAgain.invoke();
      });
    }

    if (backToMenuButton) {
      backToMenuButton.addEventListener('click', () => {
        this.onBackToMenu.invoke();
      });
    }
  }

  public show(finalTime: number, sectionsCompleted: number = 0): void {
    if (this.container) {
      // Update the stats
      const finalTimeElement = this.container.querySelector('#final-time');
      const finalProgressElement = this.container.querySelector('#final-progress');

      if (finalTimeElement) {
        const minutes = Math.floor(finalTime / 60);
        const seconds = Math.floor(finalTime % 60);
        finalTimeElement.textContent = `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
      }

      if (finalProgressElement) {
        finalProgressElement.textContent = `${sectionsCompleted} / ${this.targetSections}`;
      }

      this.container.style.display = 'flex';
      this.parent.appendChild(this.container);
    }
  }

  public hide(): void {
    if (this.container) {
      this.container.style.display = 'none';
    }
  }

  public destroy(): void {
    this.container?.remove();
    this.container = null;

    this.styleElement?.remove();
    this.styleElement = null;
  }
}
