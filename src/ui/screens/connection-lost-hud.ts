/**
 * ConnectionLostHud — shown when an online match stops answering, with the way back
 * to the main menu. Static text only (no network strings).
 */

import * as ENGINE from '@gnsx/genesys.js';

import { MenuPanel } from '../menu-panel.js';

export class ConnectionLostHud {
  private panel: MenuPanel | null = null;
  private backAction: (() => void) | null = null;

  constructor(private readonly ui: ENGINE.UIManager) {}

  public async initialize(): Promise<void> {
    this.panel = new MenuPanel(this.ui, {
      visible: false,
      overlay: 'heavy',
      title: 'Connection lost',
      subtitle: 'The match server stopped responding.',
      actions: [
        {
          label: 'Back to Menu',
          buttonOptions: ENGINE.Button.presets.dangerLarge,
          onClick: () => this.backAction?.(),
        },
      ],
    });
    await this.panel.initialize();
  }

  public show(onBack: () => void): void {
    this.backAction = onBack;
    this.panel?.show();
  }

  public hide(): void {
    this.panel?.hide();
  }

  public isVisible(): boolean {
    return this.panel?.getIsVisible() ?? false;
  }

  public destroy(): void {
    this.panel?.destroy();
    this.panel = null;
    this.backAction = null;
  }
}
