import * as ENGINE from '@gnsx/genesys.js';

export class EndGameUI {
  // Event delegate for when the restart game button is clicked
  public readonly onRestartGame = new ENGINE.Delegate<[], void>();

  private container: HTMLElement | null = null;
  private styleElement: HTMLStyleElement | null = null;
  private matchTime: number = 0;
  private enemiesKilled: number = 0;

  constructor(private parent: HTMLElement) {
    this.createEndGameHTML();
  }

  private createEndGameHTML(): void {
    // Create the main container
    this.container = document.createElement('div');
    this.container.id = 'fps-endgame-container';
    this.container.innerHTML = `
      <div class="fps-endgame-content">
        <h1 class="fps-endgame-title">Mission Complete!</h1>
        <div class="fps-endgame-stats">
          <div class="stat-item">
            <span class="stat-label">Time:</span>
            <span id="match-time" class="stat-value">--:--</span>
          </div>
          <div class="stat-item">
            <span class="stat-label">Enemies Eliminated:</span>
            <span id="enemies-killed" class="stat-value">0</span>
          </div>
          <div class="stat-item">
            <span class="stat-label">Performance:</span>
            <span id="performance-rating" class="stat-value performance">Excellent!</span>
          </div>
        </div>
        <div class="fps-endgame-buttons">
          <button id="restart-game-btn" class="fps-endgame-button fps-endgame-button-primary">
            Play Again
          </button>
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
    const styleId = 'fps-endgame-styles';
    if (document.getElementById(styleId)) {
      return; // Styles already added
    }

    this.styleElement = document.createElement('style');
    this.styleElement.id = styleId;
    this.styleElement.textContent = `
      #fps-endgame-container {
        position: absolute;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        background: linear-gradient(135deg, rgba(0,0,0,0.9), rgba(40,20,60,0.9));
        display: flex;
        justify-content: center;
        align-items: center;
        z-index: 1000;
        backdrop-filter: blur(5px);
        animation: fadeIn 0.5s ease-in;
      }

      @keyframes fadeIn {
        from { opacity: 0; }
        to { opacity: 1; }
      }

      .fps-endgame-content {
        background: rgba(20, 40, 20, 0.95);
        border: 3px solid rgba(100, 255, 100, 0.6);
        border-radius: 20px;
        padding: 50px;
        text-align: center;
        box-shadow: 0 15px 40px rgba(0,0,0,0.6);
        max-width: 600px;
        width: 90%;
        animation: slideUp 0.6s ease-out;
      }

      @keyframes slideUp {
        from { 
          opacity: 0;
          transform: translateY(50px);
        }
        to { 
          opacity: 1;
          transform: translateY(0);
        }
      }

      .fps-endgame-title {
        color: #00ff88;
        font-size: 3em;
        margin: 0 0 30px 0;
        text-shadow: 2px 2px 8px rgba(0,255,136,0.5);
        font-family: 'Arial', sans-serif;
        font-weight: bold;
        text-transform: uppercase;
        letter-spacing: 2px;
      }

      .fps-endgame-stats {
        background: rgba(0,0,0,0.3);
        border-radius: 15px;
        padding: 30px;
        margin: 30px 0;
        border: 1px solid rgba(100, 255, 100, 0.3);
      }

      .stat-item {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 15px 0;
        border-bottom: 1px solid rgba(100, 255, 100, 0.2);
        font-family: 'Arial', sans-serif;
      }

      .stat-item:last-child {
        border-bottom: none;
      }

      .stat-label {
        color: #cccccc;
        font-size: 1.3em;
        font-weight: bold;
      }

      .stat-value {
        color: #ffffff;
        font-size: 1.4em;
        font-weight: bold;
        text-shadow: 1px 1px 3px rgba(0,0,0,0.8);
      }

      .stat-value.performance {
        color: #00ff88;
        text-shadow: 1px 1px 3px rgba(0,255,136,0.5);
      }

      .fps-endgame-buttons {
        margin: 30px 0 0 0;
      }

      .fps-endgame-button {
        background: linear-gradient(135deg, #00cc66, #00aa55);
        border: none;
        color: white;
        padding: 18px 40px;
        font-size: 1.3em;
        border-radius: 10px;
        cursor: pointer;
        transition: all 0.3s ease;
        font-family: 'Arial', sans-serif;
        font-weight: bold;
        text-transform: uppercase;
        letter-spacing: 2px;
        box-shadow: 0 4px 15px rgba(0,204,102,0.3);
      }

      .fps-endgame-button:hover {
        background: linear-gradient(135deg, #00dd77, #00bb66);
        transform: translateY(-3px);
        box-shadow: 0 8px 25px rgba(0,204,102,0.5);
      }

      .fps-endgame-button:active {
        transform: translateY(-1px);
      }

      /* Performance rating colors based on time */
      .performance.excellent { color: #00ff88; }
      .performance.good { color: #ffff00; }
      .performance.average { color: #ff8800; }
      .performance.poor { color: #ff4444; }
    `;

    document.head.appendChild(this.styleElement);
  }

  private setupEventListeners(): void {
    if (!this.container) return;

    const restartButton = this.container.querySelector('#restart-game-btn');
    if (restartButton) {
      restartButton.addEventListener('click', () => {
        this.onRestartGame.invoke();
      });
    }
  }

  public setVisible(visible: boolean): void {
    if (this.container) {
      this.container.style.display = visible ? 'flex' : 'none';
    }

    if (visible) {
      this.updateDisplay();
    }
  }


  /**
   * Show the end game results with match statistics
   */
  public showResults(matchTime: number, enemiesKilled: number): void {
    this.matchTime = matchTime;
    this.enemiesKilled = enemiesKilled;
    this.setVisible(true);
  }

  private updateDisplay(): void {
    if (!this.container) return;

    // Update match time
    const timeElement = this.container.querySelector('#match-time');
    if (timeElement) {
      const minutes = Math.floor(this.matchTime / 60);
      const seconds = Math.floor(this.matchTime % 60);
      timeElement.textContent = `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
    }

    // Update enemies killed count
    const killsElement = this.container.querySelector('#enemies-killed');
    if (killsElement) {
      killsElement.textContent = this.enemiesKilled.toString();
    }

    // Update performance rating based on time
    const performanceElement = this.container.querySelector('#performance-rating');
    if (performanceElement) {
      const { rating, className } = this.calculatePerformanceRating(this.matchTime);
      performanceElement.textContent = rating;
      performanceElement.className = `stat-value performance ${className}`;
    }
  }

  private calculatePerformanceRating(time: number): { rating: string; className: string } {
    if (time <= 30) {
      return { rating: 'Lightning Fast!', className: 'excellent' };
    } else if (time <= 60) {
      return { rating: 'Excellent!', className: 'excellent' };
    } else if (time <= 120) {
      return { rating: 'Good Job!', className: 'good' };
    } else if (time <= 180) {
      return { rating: 'Not Bad!', className: 'average' };
    } else {
      return { rating: 'Keep Practicing!', className: 'poor' };
    }
  }

  public destroy(): void {
    this.container?.remove();
    this.container = null;

    this.styleElement?.remove();
    this.styleElement = null;
  }
}
