/**
 * LoadingHud - full-screen overlay with progress bar shown during session warmup.
 */

import * as ENGINE from '@gnsx/genesys.js';

import { MenuPanel } from '../menu-panel.js';

export class LoadingHud {
  private panel: MenuPanel | null = null;
  private progress: ENGINE.ProgressBar | null = null;

  constructor(private readonly ui: ENGINE.UIManager) {}

  public async initialize(): Promise<void> {
    this.panel = new MenuPanel(this.ui, {
      visible: false,
      overlay: 'gradient',
      brandTitle: 'FPS',
      brandSubtitle: 'First Person Shooter',
      title: 'Loading',
      subtitle: 'Preparing…',
    });
    await this.panel.initialize();

    this.progress = await this.panel.mountInBody(ENGINE.ProgressBar, {
      ...ENGINE.ProgressBar.presets.experienceLarge,
      currentValue: 0,
      maxValue: 1,
      minValue: 0,
      width: 320,
      label: 'Loading',
      textDisplay: 'percentage',
      animate: true,
      animationDuration: 200,
    });
  }

  public show(): void {
    this.panel?.show();
  }

  public hide(): void {
    this.panel?.hide();
  }

  /** Update discrete warmup progress (done / total) and status subtitle. */
  public setProgress(done: number, total: number, label?: string): void {
    if (this.progress) {
      const max = Math.max(1, total);
      this.progress.setMaxValue(max);
      this.progress.setValue(Math.min(done, max), true);
    }
    if (label) {
      this.panel?.setSubtitle(label);
    }
  }

  public destroy(): void {
    this.progress = null;
    this.panel?.destroy();
    this.panel = null;
  }
}
