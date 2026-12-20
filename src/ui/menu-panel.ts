/**
 * MenuPanel - full-screen menu overlay: optional brand, title, subtitle, a body slot
 * for custom content and a column of engine Buttons. Every menu screen is one of these.
 */

import * as ENGINE from '@gnsx/genesys.js';

import { GameSfxUrls, playSfx } from '../audio/game-audio.js';
import { BUILD_ID } from '../const.js';

export interface MenuPanelAction {
  label: string;
  /** Button preset (variant and size); primaryLarge when unset. */
  buttonOptions?: Partial<ENGINE.ButtonOptions>;
  onClick?: () => void;
}

export interface MenuPanelOptions extends ENGINE.BaseUIComponentOptions {
  /** Large branded title (e.g. the game name on the main menu). */
  brandTitle?: string;
  brandSubtitle?: string;
  title?: string;
  subtitle?: string;
  titleSize?: 'default' | 'hero';
  overlay?: 'gradient' | 'dim' | 'heavy' | 'none';
  actions?: MenuPanelAction[];
  /** Show a small "build <id>" badge in the corner, so a bug report names the build. */
  shouldShowBuild?: boolean;
}

const UI_HOVER_VOLUME = 0.35;

export class MenuPanel extends ENGINE.BaseUIComponent<MenuPanelOptions> {
  public static metadata: ENGINE.UIComponentMetadata = {
    displayName: 'Menu Panel',
    category: 'menu',
    summary: 'Full-screen menu overlay with brand/title text and composed Button actions.',
    useCases: ['main menu', 'pause menu', 'options', 'match end', 'dialog', 'overlay'],
    optionsType: 'MenuPanelOptions',
    assetPaths: {
      template: '@project/assets/ui/templates/menu-panel.html',
      styles: '@project/assets/ui/styles/menu-panel.css',
    },
  };

  private titleElement: HTMLElement | null = null;
  private subtitleElement: HTMLElement | null = null;
  private bodyElement: HTMLElement | null = null;
  private actionsElement: HTMLElement | null = null;
  private buttons: ENGINE.Button[] = [];

  protected override getAssetPaths() {
    return {
      templatePath: MenuPanel.metadata.assetPaths.template,
      stylesPath: MenuPanel.metadata.assetPaths.styles,
    };
  }

  protected override getDefaultOptions(): Required<MenuPanelOptions> {
    return {
      position: 'center',
      visible: true,
      customClasses: [],
      customStyles: {},
      brandTitle: '',
      brandSubtitle: '',
      title: '',
      subtitle: '',
      titleSize: 'default',
      overlay: 'dim',
      actions: [],
      shouldShowBuild: false,
    };
  }

  protected override getInitialData(): Record<string, unknown> {
    const { brandTitle, brandSubtitle, title, subtitle, overlay } = this.options;
    return { brandTitle, brandSubtitle, title, subtitle, overlay };
  }

  protected override cacheElements(): void {
    const find = (attr: string) => this.layout?.querySelector(`[${attr}]`) as HTMLElement | null;
    this.titleElement = find('data-menu-title');
    this.subtitleElement = find('data-menu-subtitle');
    this.bodyElement = find('data-menu-body');
    this.actionsElement = find('data-menu-actions');
    if (this.titleElement && this.options.titleSize === 'hero') this.titleElement.dataset.size = 'hero';
    const brand = find('data-menu-brand');
    if (brand) brand.dataset.empty = String(!this.options.brandTitle && !this.options.brandSubtitle);
  }

  protected override async onInitialize(): Promise<void> {
    await this.mountActions(this.options.actions);
    const root = this.layout?.querySelector('[data-menu-panel]') as HTMLElement | null;
    if (this.options.shouldShowBuild && root) {
      const slot = document.createElement('div');
      slot.className = 'fps-menu-panel__build';
      root.appendChild(slot);
      await this.mountChild(ENGINE.Badge, { label: `build ${BUILD_ID}`, size: 'small' }, slot);
    }
  }

  /** Slot for custom content (sliders, stat lists). */
  public getBodyElement(): HTMLElement | null {
    return this.bodyElement;
  }

  /** Mount a kit widget into the body slot; it is destroyed with the panel. */
  public async mountInBody<
    TOpts extends ENGINE.BaseUIComponentOptions,
    TChild extends ENGINE.BaseUIComponent<TOpts>,
  >(
    ComponentClass: new (ui: ENGINE.UIManager, options: TOpts) => TChild,
    options: TOpts,
  ): Promise<TChild | null> {
    if (!this.bodyElement) return null;
    const slot = document.createElement('div');
    this.bodyElement.appendChild(slot);
    return this.mountChild(ComponentClass, options, slot);
  }

  public setTitle(title: string): void {
    if (this.titleElement) this.titleElement.textContent = title;
  }

  public setSubtitle(subtitle: string): void {
    if (this.subtitleElement) this.subtitleElement.textContent = subtitle;
  }

  /** Replace the action buttons. */
  public async setActions(actions: MenuPanelAction[]): Promise<void> {
    await this.mountActions(actions);
  }

  private async mountActions(actions: MenuPanelAction[]): Promise<void> {
    if (!this.actionsElement) return;
    for (const button of this.buttons) this.unmountChild(button);
    this.buttons = [];
    this.actionsElement.replaceChildren();

    for (const action of actions) {
      const slot = document.createElement('div');
      slot.className = 'fps-menu-panel__action-slot';
      slot.addEventListener('mouseenter', () => playSfx(null, GameSfxUrls.uiHover, UI_HOVER_VOLUME));
      this.actionsElement.appendChild(slot);
      this.buttons.push(await this.mountChild(
        ENGINE.Button,
        {
          ...ENGINE.Button.presets.primaryLarge,
          ...action.buttonOptions,
          label: action.label,
          onClick: () => {
            playSfx(null, GameSfxUrls.uiClick);
            action.onClick?.();
          },
        },
        slot,
      ));
    }
  }
}
