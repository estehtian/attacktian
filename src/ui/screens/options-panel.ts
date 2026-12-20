/**
 * OptionsPanel - shared overlay for mouse sensitivity, music volume and effects volume.
 * Opened from MainMenuHud or PauseMenuHud. The range sliders are plain inputs (the UI
 * kit has no slider widget); each change is saved and applied at once.
 */

import * as ENGINE from '@gnsx/genesys.js';

import { setEffectsVolume, setMusicVolume } from '../../audio/game-audio.js';
import {
  getSavedEffectsVolume,
  getSavedMusicVolume,
  getSavedSensitivity,
  setSavedEffectsVolume,
  setSavedMusicVolume,
  setSavedSensitivity,
} from '../../game/game-settings.js';
import { FpsPlayerController } from '../../player/fps-player-controller.js';
import { MenuPanel } from '../menu-panel.js';

interface RangeField {
  id: string;
  label: string;
  min: number;
  max: number;
  step: number;
  read: () => number;
  format: (value: number) => string;
  apply: (value: number) => void;
}

const percent = (value: number): string => `${Math.round(value * 100)}%`;

export class OptionsPanel {
  private panel: MenuPanel | null = null;
  private backAction: (() => void) | null = null;

  private readonly fields: RangeField[] = [
    {
      id: 'opt-sensitivity', label: 'Mouse Sensitivity', min: 0.02, max: 0.5, step: 0.01,
      read: getSavedSensitivity, format: (v) => v.toFixed(2), apply: (v) => this.applySensitivity(v),
    },
    {
      id: 'opt-music-volume', label: 'Music Volume', min: 0, max: 1, step: 0.05,
      read: getSavedMusicVolume, format: percent, apply: (v) => { setSavedMusicVolume(v); setMusicVolume(v); },
    },
    {
      id: 'opt-effects-volume', label: 'Effects Volume', min: 0, max: 1, step: 0.05,
      read: getSavedEffectsVolume, format: percent, apply: (v) => { setSavedEffectsVolume(v); setEffectsVolume(v); },
    },
  ];

  constructor(private readonly ui: ENGINE.UIManager, private readonly world: ENGINE.World) {}

  public async initialize(): Promise<void> {
    this.panel = new MenuPanel(this.ui, {
      visible: false,
      overlay: 'heavy',
      title: 'Options',
      actions: [{
        label: 'Back',
        onClick: () => {
          this.hide();
          this.backAction?.();
        },
      }],
    });
    await this.panel.initialize();
  }

  public show(onBack: () => void): void {
    this.backAction = onBack;
    // Rebuild each time so the sliders show the saved values.
    this.panel?.getBodyElement()?.replaceChildren(...this.fields.map((field) => this.createRangeField(field)));
    this.panel?.show();
  }

  public hide(): void {
    this.panel?.hide();
  }

  public destroy(): void {
    this.panel?.destroy();
    this.panel = null;
  }

  private createRangeField(field: RangeField): HTMLElement {
    const value = field.read();

    const label = document.createElement('label');
    label.className = 'fps-menu-field__label';
    label.htmlFor = field.id;
    label.textContent = field.label;

    const input = document.createElement('input');
    input.id = field.id;
    input.type = 'range';
    input.min = String(field.min);
    input.max = String(field.max);
    input.step = String(field.step);
    input.value = String(value);

    const valueEl = document.createElement('span');
    valueEl.className = 'fps-menu-field__value';
    valueEl.textContent = field.format(value);

    input.addEventListener('input', () => {
      const v = parseFloat(input.value);
      valueEl.textContent = field.format(v);
      field.apply(v);
    });

    const row = document.createElement('div');
    row.className = 'fps-menu-field__row';
    row.append(input, valueEl);

    const element = document.createElement('div');
    element.className = 'fps-menu-field';
    element.append(label, row);
    return element;
  }

  /** Save, then update the live controller, or the default look settings before play. */
  private applySensitivity(value: number): void {
    setSavedSensitivity(value);
    const controller = this.world.getPlayerControllerAt(0);
    if (controller instanceof FpsPlayerController) {
      controller.mouseSensitivity = value;
      controller.applyMouseSensitivity();
      return;
    }
    ENGINE.DefaultPlayerController.inputSettings.lookSensitivity = value;
  }
}
