/**
 * FpsHud - the in-game HUD: health bar, ammo counter, reload indicator, crosshair,
 * hit marker, damage flash, objective text, pickup message and the god-mode toast
 * (F5, only when `DEBUG` is on).
 *
 * It listens to the local FpsPawn, which raises the same events in single player and,
 * through its client RPCs, on an online client: `onPlayerDamage`, `onHitConfirmed`,
 * `FpsPawn.onPickupCollected`, and the active weapon's `onShot` and `onAmmoChanged`.
 *
 * Engine widgets draw the bars, ammo, reload and crosshair. The hit marker and the two
 * text plates are a few DOM elements: they need a fixed dark plate that reads over a
 * bright scene, and every string goes in with textContent.
 */

import * as ENGINE from '@gnsx/genesys.js';

import { DamageIndicator } from './damage-indicator.js';

import { FpsPawn } from '../../player/fps-pawn.js';
import type { FpsWeapon } from '../../weapons/fps-weapon.js';
import { ShotgunWeaponNode } from '../../weapons/shotgun-weapon-node.js';

const CROSSHAIR_SIZE = 32;
/** Larger resting reticle for the shotgun so the spread reads clearly. */
const CROSSHAIR_SHOTGUN_SIZE = 64;
const CROSSHAIR_BLOOM_SIZE = 96;
const CROSSHAIR_BLOOM_MS = 180;
const HIT_MARKER_MS = 200;
const PICKUP_MESSAGE_MS = 2000;
const GOD_MODE_TOAST_MS = 2000;
const LOW_HEALTH_FRACTION = 0.3;

const HIT_MARKER_SVG = `<svg width="20" height="20" viewBox="0 0 20 20" stroke-width="2" stroke-linecap="round">
  <line x1="2" y1="2" x2="8" y2="8"/><line x1="18" y1="2" x2="12" y2="8"/>
  <line x1="2" y1="18" x2="8" y2="12"/><line x1="18" y1="18" x2="12" y2="12"/>
</svg>`;

export class FpsHud {
  private healthBar: ENGINE.ProgressBar | null = null;
  private ammoCounter: ENGINE.AmmoCounter | null = null;
  private reloadIndicator: ENGINE.ReloadIndicator | null = null;
  private crosshair: ENGINE.Crosshair | null = null;
  private godModeToast: ENGINE.Achievement | null = null;
  private damageIndicator: DamageIndicator | null = null;

  private hitMarker: HTMLElement | null = null;
  private goalText: HTMLElement | null = null;
  private pickupMessage: HTMLElement | null = null;

  private readonly timers = new Map<string, number>();
  private crosshairRestSize = CROSSHAIR_SIZE;

  private readonly onPickup = (label: string): void => this.showPickupMessage(label);
  /** Removed and rebuilt by each bindPawn. */
  private readonly pawnUnsubs: Array<() => void> = [];

  constructor(private readonly ui: ENGINE.UIManager, private readonly container: HTMLElement) {}

  public async initialize(): Promise<void> {
    this.healthBar = new ENGINE.ProgressBar(this.ui, {
      ...ENGINE.ProgressBar.presets.healthLarge,
      position: 'top-left',
      currentValue: 100,
      maxValue: 100,
      width: 280,
      textDisplay: 'value',
      // Keep the label when low health switches the theme to 'custom' (its label is empty).
      label: 'Health',
      animate: true,
    });
    await this.healthBar.initialize();
    this.healthBar.setPosition({
      position: 'absolute',
      top: '24px',
      left: '24px',
      'z-index': '1000',
      'background-color': '#2a2d44',
      border: '1px solid rgba(255, 255, 255, 0.1)',
      'border-radius': '12px',
      padding: '12px 16px',
      'box-sizing': 'border-box',
    }, '.ui-progress-bar');
    // Brighter text on the dark plate (the kit default is a muted grey).
    this.healthBar.setPosition({ color: '#e8eaed' }, '.ui-progress-bar-label');
    this.healthBar.setPosition({ color: '#e8eaed' }, '.ui-progress-bar-value');

    this.ammoCounter = new ENGINE.AmmoCounter(this.ui, { position: 'bottom-right', weaponName: 'RIFLE' });
    await this.ammoCounter.initialize();
    this.ammoCounter.setPosition({ bottom: '24px', right: '24px' }, '.ui-ammo-counter');

    this.reloadIndicator = new ENGINE.ReloadIndicator(this.ui, { position: 'center', visible: false, text: 'RELOADING' });
    await this.reloadIndicator.initialize();

    this.crosshair = new ENGINE.Crosshair(this.ui, {
      ...ENGINE.Crosshair.presets.scope,
      position: 'center',
      size: CROSSHAIR_SIZE,
      color: 'white',
      accentColor: 'white',
    });
    await this.crosshair.initialize();

    this.godModeToast = new ENGINE.Achievement(this.ui, { position: 'bottom-center', visible: false });
    await this.godModeToast.initialize();

    this.damageIndicator = new DamageIndicator(this.container);

    this.hitMarker = this.addElement(`
      top: 50%; left: 50%; transform: translate(-50%, -50%); width: 20px; height: 20px;
      stroke: white; opacity: 0; transition: opacity 0.05s ease; z-index: 9995;`);
    this.hitMarker.innerHTML = HIT_MARKER_SVG;

    this.goalText = this.addElement(`
      top: 10%; left: 50%; transform: translateX(-50%); max-width: min(720px, 90vw);
      padding: 8px 18px; border-radius: 8px; border: 1px solid rgba(255, 255, 255, 0.14);
      background: rgba(0, 0, 0, 0.55); color: #ffffff; font: 600 16px sans-serif; text-align: center;
      text-shadow: 0 1px 4px rgba(0, 0, 0, 0.85); z-index: 9985;`);
    this.goalText.textContent = 'Defeat the enemy!';

    this.pickupMessage = this.addElement(`
      top: 35%; left: 50%; transform: translateX(-50%); padding: 8px 20px; border-radius: 6px;
      background: rgba(0, 0, 0, 0.75); color: #ffe066; font: bold 18px sans-serif; white-space: nowrap;
      opacity: 0; transition: opacity 0.2s ease; z-index: 9990;`);

    FpsPawn.onPickupCollected.add(this.onPickup);

    // Hidden until GameStateManager starts play.
    this.hide();
  }

  /** Bind to the local player's pawn. Calling it again replaces the previous pawn's listeners. */
  public bindPawn(pawn: FpsPawn): void {
    this.unbindPawn();

    const onHealth = (current: number, max: number): void => {
      this.healthBar?.setMaxValue(max);
      this.healthBar?.setValue(current);
      if (current / max < LOW_HEALTH_FRACTION) {
        this.healthBar?.setTheme('custom');
        this.healthBar?.setFillColor('#ef4444');
      } else {
        this.healthBar?.setTheme('health');
      }
    };
    onHealth(pawn.stats.getCurrentHealth(), pawn.stats.getMaxHealth());
    this.bind(pawn.stats.onHealthChanged, onHealth);
    this.bind(pawn.onPlayerDamage, (directionAngle) => this.damageIndicator?.flash(directionAngle));
    this.bind(pawn.onHitConfirmed, (isKill) => this.showHitMarker(isKill));
    this.bind(pawn.stats.onGodModeChanged, (enabled) => this.godModeToast?.show({
      title: enabled ? 'God mode ON' : 'God mode OFF',
      description: enabled ? '[F5] Full health, invulnerable' : '[F5] God mode disabled',
      duration: GOD_MODE_TOAST_MS,
      rarity: enabled ? 'epic' : 'common',
    }));

    const loadout = pawn.loadout;
    if (!loadout) return;

    const syncWeapon = (): void => {
      const weapon = pawn.weapon;
      this.syncAmmo(weapon);
      this.setReloading(weapon.isReloadInProgress());
      this.crosshairRestSize = weapon instanceof ShotgunWeaponNode ? CROSSHAIR_SHOTGUN_SIZE : CROSSHAIR_SIZE;
      this.clearTimer('bloom');
      this.crosshair?.setSize(this.crosshairRestSize);
    };
    syncWeapon();
    this.bind(loadout.onWeaponChanged, syncWeapon);

    // Each weapon reports only while it is the one in hand.
    for (const weapon of loadout.weapons) {
      const ifActive = (run: () => void) => (): void => {
        if (pawn.weapon === weapon) run();
      };
      this.bind(weapon.onAmmoChanged, ifActive(() => this.syncAmmo(weapon)));
      this.bind(weapon.onReloadStarted, ifActive(() => this.setReloading(true)));
      this.bind(weapon.onReloadCompleted, ifActive(() => this.setReloading(false)));
      if (weapon instanceof ShotgunWeaponNode) {
        this.bind(weapon.onShot, ifActive(() => this.bloomCrosshair()));
      }
    }
  }

  public showGoalText(text: string): void {
    if (!this.goalText) return;
    this.goalText.textContent = text;
    this.goalText.style.display = '';
  }

  /** Show every widget (entering play). The reload indicator waits for a reload. */
  public show(): void {
    this.setVisible(true);
  }

  /** Hide every widget (menus and pause). */
  public hide(): void {
    this.setVisible(false);
  }

  /** Hide and clear the objective text, so nothing carries into the next session. */
  public reset(): void {
    this.hide();
    if (this.goalText) this.goalText.textContent = '';
  }

  public destroy(): void {
    this.unbindPawn();
    FpsPawn.onPickupCollected.remove(this.onPickup);
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    for (const widget of [this.healthBar, this.ammoCounter, this.reloadIndicator, this.crosshair, this.godModeToast]) {
      widget?.destroy();
    }
    this.damageIndicator?.destroy();
    for (const element of [this.hitMarker, this.goalText, this.pickupMessage]) element?.remove();
  }

  private bind<D extends ENGINE.Delegate<any[], void>>(delegate: D, handler: Parameters<D['add']>[0]): void {
    delegate.add(handler);
    this.pawnUnsubs.push(() => delegate.remove(handler));
  }

  private unbindPawn(): void {
    for (const unsub of this.pawnUnsubs.splice(0)) unsub();
  }

  private setVisible(visible: boolean): void {
    for (const widget of [this.healthBar, this.ammoCounter, this.crosshair]) {
      if (visible) widget?.show();
      else widget?.hide();
    }
    this.reloadIndicator?.hide();
    for (const element of [this.hitMarker, this.goalText]) {
      if (element) element.style.display = visible ? '' : 'none';
    }
  }

  private syncAmmo(weapon: FpsWeapon): void {
    this.ammoCounter?.setAmmo(weapon.getCurrentAmmo(), weapon.getMaxAmmo());
    this.ammoCounter?.setWeaponName(`${weapon.displayName} · ${weapon.ammo.reserve}`);
  }

  private setReloading(reloading: boolean): void {
    if (reloading) {
      this.reloadIndicator?.show();
      void this.reloadIndicator?.startReload();
    } else {
      this.reloadIndicator?.cancelReload();
      this.reloadIndicator?.hide();
    }
  }

  private bloomCrosshair(): void {
    this.crosshair?.setSize(CROSSHAIR_BLOOM_SIZE);
    this.startTimer('bloom', CROSSHAIR_BLOOM_MS, () => this.crosshair?.setSize(this.crosshairRestSize));
  }

  private showHitMarker(isKill: boolean): void {
    if (!this.hitMarker) return;
    this.hitMarker.style.stroke = isKill ? '#ef4444' : 'white';
    this.hitMarker.style.opacity = '1';
    this.startTimer('hit', HIT_MARKER_MS, () => {
      if (this.hitMarker) this.hitMarker.style.opacity = '0';
    });
  }

  private showPickupMessage(text: string): void {
    if (!this.pickupMessage) return;
    this.pickupMessage.textContent = text;
    this.pickupMessage.style.opacity = '1';
    this.startTimer('pickup', PICKUP_MESSAGE_MS, () => {
      if (this.pickupMessage) this.pickupMessage.style.opacity = '0';
    });
  }

  /** A HUD element in the game container that never takes the mouse. */
  private addElement(css: string): HTMLElement {
    const element = document.createElement('div');
    element.style.cssText = `position: absolute; pointer-events: none; ${css}`;
    this.container.appendChild(element);
    return element;
  }

  /** Run `done` after `ms`, replacing any pending timer of the same name. */
  private startTimer(name: string, ms: number, done: () => void): void {
    this.clearTimer(name);
    this.timers.set(name, window.setTimeout(() => {
      this.timers.delete(name);
      done();
    }, ms));
  }

  private clearTimer(name: string): void {
    const timer = this.timers.get(name);
    if (timer !== undefined) clearTimeout(timer);
    this.timers.delete(name);
  }
}
