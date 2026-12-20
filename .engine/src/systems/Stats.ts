/**
 * Global render-statistics store (`Stats`, a `StatsManager` singleton) that `GameLoop` refills from the renderer every
 * frame, plus the `StatsDisplay` overlay that `World` creates for the show stats console command.
 *
 * @gotcha `enabled` gates nothing: `updateRenderStats` always runs, and `resetStats` is called only by
 * `StatsDisplay.tick`, so counters from `incrementStat` grow forever without a `StatsDisplay`.
 *
 * @module
 */

import type { IGenesysRenderer } from '../render/IGenesysRenderer.js';
import type * as THREE from 'three';

/**
 * Statistic types tracked by the stats manager
 *
 * @public
 */
export enum StatsType {
  DrawCalls = 'Draw Calls',
  Triangles = 'Triangles',
  Points = 'Points',
  Lines = 'Lines',
}

/**
 * Global render-statistics store (`Stats`, a `StatsManager` singleton) that `GameLoop` refills from the renderer every
 * frame, plus the `StatsDisplay` overlay that `World` creates for the show stats console command.
 *
 * @public
 */
export class StatsManager {
  public enabled: boolean = false;

  private stats: Map<string, number> = new Map();
  private geometries: Set<THREE.BufferGeometry> = new Set();
  private materials: Set<THREE.Material> = new Set();

  private static instance: StatsManager | null = null;
  public static getInstance(): StatsManager {
    StatsManager.instance ??= new StatsManager();
    return StatsManager.instance;
  }

  public resetStats(): void {
    for (const stat of this.stats.keys()) {
      this.stats.set(stat, 0);
    }
  }

  public incrementStat(type: string, amount: number = 1): void {
    this.stats.set(type, this.getStat(type) + amount);
  }

  public decrementStat(type: string, amount: number = 1): void {
    this.stats.set(type, this.getStat(type) - amount);
  }

  public setStat(type: string, value: number): void {
    this.stats.set(type, value);
  }

  public getStat(type: string): number {
    return this.stats.get(type) ?? 0;
  }

  public getAllStats(): Map<string, number> {
    return new Map(this.stats);
  }

  /**
   * Copies the renderer's draw, triangle, point and line counts into the stats, then resets the renderer info.
   *
   * @gotcha Turns off the renderer info's autoReset and resets it on every call, so call it once per frame.
   */
  public updateRenderStats(renderer: IGenesysRenderer) {
    const webgl = renderer.asWebGL();
    const webgpu = renderer.asWebGPU();
    if (webgl) {
      const info = webgl.info;
      info.autoReset = false;
      this.setStat(StatsType.DrawCalls, info.render.calls);
      this.setStat(StatsType.Triangles, info.render.triangles);
      this.setStat(StatsType.Points, info.render.points);
      this.setStat(StatsType.Lines, info.render.lines);
      info.reset();
    }

    if (webgpu) {
      const info = webgpu.info;
      info.autoReset = false;
      this.setStat(StatsType.DrawCalls, info.render.drawCalls);
      this.setStat(StatsType.Triangles, info.render.triangles);
      this.setStat(StatsType.Points, info.render.points);
      this.setStat(StatsType.Lines, info.render.lines);
      info.reset();
    }
  }
}

/** @public */
export const Stats = StatsManager.getInstance();

/** @internal @derived */
export class StatsDisplay {
  private statsOverlay: HTMLElement | null = null;
  private statsListEl: HTMLElement | null = null;
  private statRows = new Map<string, { valueEl: HTMLElement }>();
  private gameContainer: HTMLElement;

  constructor(gameContainer: HTMLElement) {
    this.gameContainer = gameContainer;
  }

  /**
   * Hides the overlay without disposing it so a parked world can restore it on attach.
   */
  public setSessionVisible(visible: boolean): void {
    if (!this.statsOverlay) {
      return;
    }
    this.statsOverlay.style.display = visible ? '' : 'none';
  }

  /** Removes the overlay and marks stats as disabled. */
  public dispose(): void {
    if (this.statsOverlay) {
      this.statsOverlay.remove();
      this.statsOverlay = null;
      this.statsListEl = null;
      this.statRows.clear();
    }
    Stats.enabled = false;
  }

  public toggle(): void {
    if (this.statsOverlay) {
      this.statsOverlay.remove();
      this.statsOverlay = null;
      this.statsListEl = null;
      this.statRows.clear();
    } else {
      this.statsOverlay = document.createElement('div');
      this.statsOverlay.style.cssText = `
      position: absolute;
      top: 20px;
      right: 20px;
      width: 300px;
      background: #1a1a1a;
      color: #e0e0e0;
      border-radius: 8px;
      padding: 16px;
      font-family: monospace;
      font-size: 14px;
      z-index: 1000;
    `;

      const header = document.createElement('div');
      header.style.cssText = 'display: flex; align-items: center; margin-bottom: 12px; padding-bottom: 8px; border-bottom: 1px solid #444;';

      const icon = document.createElement('div');
      icon.style.cssText = 'width: 16px; height: 16px; margin-right: 8px; background: linear-gradient(45deg, #ff69b4, #87ceeb, #90ee90); border-radius: 2px;';

      const title = document.createElement('div');
      title.style.cssText = 'color: #4caf50; font-weight: bold;';
      title.textContent = 'Stats';

      header.append(icon, title);

      this.statsListEl = document.createElement('div');
      this.statsOverlay.append(header, this.statsListEl);
      this.gameContainer.appendChild(this.statsOverlay);
    }
    Stats.enabled = !!this.statsOverlay;
  }

  private updateStatsOverlay(): void {
    if (!this.statsOverlay || !this.statsListEl) {
      return;
    }

    const allStats = Stats.getAllStats();

    if (allStats.size === 0) {
      return;
    }

    for (const [name, value] of allStats) {
      let row = this.statRows.get(name);
      if (!row) {
        const rowEl = document.createElement('div');
        rowEl.style.cssText = 'margin: 4px 0;';

        const nameEl = document.createElement('span');
        nameEl.style.color = '#ff9800';
        nameEl.textContent = `${name}: `;

        const valueEl = document.createElement('span');
        valueEl.style.color = 'white';

        rowEl.append(nameEl, valueEl);
        this.statsListEl.appendChild(rowEl);
        row = { valueEl };
        this.statRows.set(name, row);
      }

      const text = String(value);
      if (row.valueEl.textContent !== text) {
        row.valueEl.textContent = text;
      }
    }
  }

  /**
   * Updates the stats overlay content with current stats, then zeroes every stat.
   * Called by the world tick
   */
  public tick(): void {
    this.updateStatsOverlay();
    Stats.resetStats();
  }
}
