/**
 * PauseMenuHud - semi-transparent overlay shown when the game is paused.
 * Single player freezes the game behind it; online it is only an overlay
 * (the match keeps running) and the last button leaves the match.
 */

import * as ENGINE from '@gnsx/genesys.js';

import { MenuPanel } from '../menu-panel.js';
import { OptionsPanel } from './options-panel.js';

export class PauseMenuHud {
  private panel: MenuPanel | null = null;
  private options: OptionsPanel | null = null;
  /** True from show() to hide(), also while Options is open on top. */
  private visible: boolean = false;
  private resumeAction: (() => void) | null = null;
  private mainMenuAction: (() => void) | null = null;

  /** @param exitLabel Label of the last button ("Main Menu" solo, "Leave Match" online). */
  constructor(
    private readonly ui: ENGINE.UIManager,
    private readonly world: ENGINE.World,
    private readonly exitLabel: string = 'Main Menu',
  ) {}

  public async initialize(): Promise<void> {
    this.panel = new MenuPanel(this.ui, {
      visible: false,
      title: 'Paused',
      shouldShowBuild: true,
      actions: [
        {
          label: 'Resume',
          buttonOptions: ENGINE.Button.presets.successLarge,
          onClick: () => {
            this.hide();
            this.resumeAction?.();
          },
        },
        {
          label: 'Options',
          buttonOptions: ENGINE.Button.presets.outlineLarge,
          onClick: () => {
            this.panel?.hide();
            this.options?.show(() => this.panel?.show());
          },
        },
        {
          label: this.exitLabel,
          buttonOptions: ENGINE.Button.presets.dangerLarge,
          onClick: () => {
            this.hide();
            this.mainMenuAction?.();
          },
        },
      ],
    });
    await this.panel.initialize();

    this.options = new OptionsPanel(this.ui, this.world);
    await this.options.initialize();
  }

  public show(onResume: () => void, onMainMenu: () => void): void {
    this.resumeAction = onResume;
    this.mainMenuAction = onMainMenu;
    this.panel?.show();
    this.visible = true;
  }

  public hide(): void {
    this.options?.hide();
    this.panel?.hide();
    this.visible = false;
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public destroy(): void {
    this.options?.destroy();
    this.options = null;
    this.panel?.destroy();
    this.panel = null;
  }
}
