/**
 * MatchEndHud - match result overlay: title, subtitle, a stat list and
 * Play Again / Main Menu actions. Content comes from a MatchSummary built by
 * the active mode; every string is written with textContent.
 * Banner + actions share one MenuPanel (avoids CenterMessage z-index fight).
 */

import * as ENGINE from '@gnsx/genesys.js';

import type { MatchSummary } from '../../game/match-summary.js';
import { MenuPanel } from '../menu-panel.js';

export class MatchEndHud {
  private panel: MenuPanel | null = null;
  private statsElement: HTMLElement | null = null;
  private playAgainAction: (() => void) | null = null;
  private mainMenuAction: (() => void) | null = null;

  constructor(private readonly ui: ENGINE.UIManager) {}

  public async initialize(): Promise<void> {
    this.panel = new MenuPanel(this.ui, {
      visible: false,
      overlay: 'dim',
      title: 'Level Complete',
      subtitle: 'Mission Accomplished',
      titleSize: 'hero',
      actions: [
        {
          label: 'Play Again',
          buttonOptions: ENGINE.Button.presets.successLarge,
          onClick: () => {
            this.hide();
            this.playAgainAction?.();
          },
        },
        {
          label: 'Main Menu',
          buttonOptions: ENGINE.Button.presets.outlineLarge,
          onClick: () => {
            this.hide();
            this.mainMenuAction?.();
          },
        },
      ],
    });
    await this.panel.initialize();

    // Gold victory title (CenterMessage-style hero, MatchEnd-specific colour)
    this.panel.setPosition({ color: '#ffd700' }, '[data-menu-title]');

    const body = this.panel.getBodyElement();
    if (body) {
      this.statsElement = document.createElement('dl');
      this.statsElement.className = 'fps-match-stats';
      body.appendChild(this.statsElement);
    }
  }

  public show(summary: MatchSummary, onPlayAgain: () => void, onMainMenu: () => void): void {
    this.playAgainAction = onPlayAgain;
    this.mainMenuAction = onMainMenu;
    this.panel?.setTitle(summary.title);
    this.panel?.setSubtitle(summary.subtitle);
    this.renderStats(summary);
    this.panel?.show();
  }

  public hide(): void {
    this.panel?.hide();
  }

  public destroy(): void {
    this.panel?.destroy();
    this.panel = null;
    this.statsElement = null;
  }

  private renderStats(summary: MatchSummary): void {
    const list = this.statsElement;
    if (!list) return;
    list.replaceChildren();
    for (const stat of summary.stats) {
      const row = document.createElement('div');
      row.className = 'fps-match-stats__row';
      const label = document.createElement('dt');
      label.className = 'fps-match-stats__label';
      label.textContent = stat.label;
      const value = document.createElement('dd');
      value.className = 'fps-match-stats__value';
      value.textContent = stat.value;
      row.append(label, value);
      list.appendChild(row);
    }
  }
}
