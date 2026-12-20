/**
 * MainMenuHud - full-screen main menu: Play Solo, Play Online, Options.
 *
 * Play Online swaps the buttons for a "Finding a match" state with Cancel. When a
 * match is found the server makes this client load the online scene, which
 * replaces this menu; a failed search returns here with a one-line reason.
 */

import * as ENGINE from '@gnsx/genesys.js';

import { cancelOnlineSearch, findOnlineDeathmatch } from '../../game/online-match.js';
import { MenuPanel, type MenuPanelAction } from '../menu-panel.js';
import { OptionsPanel } from './options-panel.js';

export class MainMenuHud {
  private panel: MenuPanel | null = null;
  private options: OptionsPanel | null = null;
  private playSoloAction: (() => void) | null = null;
  private isSearching: boolean = false;

  constructor(private readonly ui: ENGINE.UIManager, private readonly world: ENGINE.World) {}

  public async initialize(): Promise<void> {
    this.panel = new MenuPanel(this.ui, {
      visible: false,
      overlay: 'gradient',
      brandTitle: 'FPS',
      brandSubtitle: 'First Person Shooter',
      actions: this.mainActions(),
      shouldShowBuild: true,
    });
    await this.panel.initialize();

    this.options = new OptionsPanel(this.ui, this.world);
    await this.options.initialize();
  }

  public show(onPlaySolo: () => void): void {
    this.playSoloAction = onPlaySolo;
    this.panel?.show();
  }

  public hide(): void {
    this.options?.hide();
    this.panel?.hide();
  }

  public destroy(): void {
    if (this.isSearching) void cancelOnlineSearch(this.world);
    this.options?.destroy();
    this.options = null;
    this.panel?.destroy();
    this.panel = null;
  }

  private mainActions(): MenuPanelAction[] {
    return [
      {
        label: 'Play Solo',
        onClick: () => {
          this.hide();
          this.playSoloAction?.();
        },
      },
      {
        label: 'Play Online',
        buttonOptions: ENGINE.Button.presets.successLarge,
        onClick: () => void this.playOnline(),
      },
      {
        label: 'Options',
        buttonOptions: ENGINE.Button.presets.outlineLarge,
        onClick: () => {
          this.panel?.hide();
          this.options?.show(() => this.panel?.show());
        },
      },
    ];
  }

  private async playOnline(): Promise<void> {
    const panel = this.panel;
    if (!panel || this.isSearching) return;
    this.isSearching = true;

    panel.setTitle('Finding a match');
    panel.setSubtitle('Searching for players…');
    await panel.setActions([{
      label: 'Cancel',
      buttonOptions: ENGINE.Button.presets.outlineLarge,
      onClick: () => void cancelOnlineSearch(this.world),
    }]);

    const result = await findOnlineDeathmatch(this.world, (text) => this.panel?.setSubtitle(text));
    this.isSearching = false;
    if (result.kind === 'joined' || !this.panel) return;

    this.panel.setTitle('');
    this.panel.setSubtitle(result.kind === 'failed' ? result.message : '');
    await this.panel.setActions(this.mainActions());
  }
}
