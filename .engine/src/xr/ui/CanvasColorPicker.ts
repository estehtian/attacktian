/**
 * Color picker drawn into a `CanvasUI` canvas, created by it for `picker` elements. Draws a saturation/brightness
 * square, a hue strip and a swatch with the hex text; the choice is read back as hex, RGBA or `THREE.Color`.
 *
 * @remarks
 * `CanvasUI` builds it lazily on the first draw, taking the element's position, size and initial hex from the config
 * and `content`, and forwards the config's `onChange`. All rectangles are in canvas pixels.
 *
 * @module
 */

import * as THREE from 'three';

interface ColorRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface ColorData {
  hex: string;
  base: string;
}

/** @public @derived reachable */
export interface Point {
  x: number;
  y: number;
}

/**
 * Color picker drawn into a `CanvasUI` canvas, created by it for `picker` elements. Draws a saturation/brightness
 * square, a hue strip and a swatch with the hex text; the choice is read back as hex, RGBA or `THREE.Color`.
 *
 * @public @derived reachable
 */
export class CanvasColorPicker {
  public needsUpdate: boolean = false;
  public onChange?: (hex: string) => void;

  private picker!: ColorRect;
  private strip!: ColorRect;
  private color!: ColorRect & ColorData;
  private hex!: ColorRect;
  private font!: string;
  private ctx?: CanvasRenderingContext2D;
  private grdWhite?: CanvasGradient;
  private grdBlack?: CanvasGradient;
  private grdStrip?: CanvasGradient;

  constructor(x: number, y: number, w: number, h: number, col: string) {
    this.init(x, y, w, h);
    this.color.hex = col;
    this.color.base = '#FF0000';
  }

  private init(x: number, y: number, w: number, h: number): void {
    const left = w * 0.85;
    const top = h * 0.85;
    const gap = Math.max(w * 0.05, h * 0.05);
    const splitWidth = (left - gap) * 0.5;

    this.picker = { x, y, width: left - gap, height: top - gap };
    this.strip = { x: left + x, y, width: w - left, height: h };
    this.color = { x, y: top + y, width: splitWidth, height: h - top, hex: '', base: '' };
    this.hex = { x: splitWidth + gap + x, y: top + y + (h - top) * 0.5, width: splitWidth, height: h - top };

    const fontSize = splitWidth * 0.2;
    this.font = `${fontSize}px sans-serif`;

    // Clean up existing gradients
    delete this.grdWhite;
    delete this.grdBlack;
    delete this.grdStrip;
  }

  private createGradients(ctx: CanvasRenderingContext2D): void {
    this.grdWhite = ctx.createLinearGradient(this.picker.x, 0, this.picker.x + this.picker.width, 0);
    this.grdWhite.addColorStop(0, 'rgba(255,255,255,1)');
    this.grdWhite.addColorStop(1, 'rgba(255,255,255,0)');

    this.grdBlack = ctx.createLinearGradient(0, this.picker.y, 0, this.picker.y + this.picker.height);
    this.grdBlack.addColorStop(0, 'rgba(0,0,0,0)');
    this.grdBlack.addColorStop(1, 'rgba(0,0,0,1)');

    const grd = ctx.createLinearGradient(0, this.strip.y, 0, this.strip.y + this.strip.height);
    grd.addColorStop(0.05, 'rgba(255, 0, 0, 1)');
    grd.addColorStop(0.17, 'rgba(255, 255, 0, 1)');
    grd.addColorStop(0.34, 'rgba(0, 255, 0, 1)');
    grd.addColorStop(0.51, 'rgba(0, 255, 255, 1)');
    grd.addColorStop(0.68, 'rgba(0, 0, 255, 1)');
    grd.addColorStop(0.85, 'rgba(255, 0, 255, 1)');
    grd.addColorStop(0.95, 'rgba(255, 0, 0, 1)');
    this.grdStrip = grd;
  }

  public get hexStr(): string {
    let hex = this.color.hex.replace('#', '');

    if (hex.length === 3) {
      hex = `${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`;
    }

    return hex;
  }

  public get colRGBA(): string {
    const hex = this.hexStr;
    const r = parseInt(hex.substring(0, 2), 16);
    const g = parseInt(hex.substring(2, 4), 16);
    const b = parseInt(hex.substring(4, 6), 16);
    return `rgba(${r},${g},${b},1)`;
  }

  public get colTHREE(): THREE.Color {
    const hex = this.hexStr;
    const r = parseInt(hex.substring(0, 2), 16) / 255.0;
    const g = parseInt(hex.substring(2, 4), 16) / 255.0;
    const b = parseInt(hex.substring(4, 6), 16) / 255.0;
    return new THREE.Color(r, g, b);
  }

  public get colR(): number {
    const hex = this.hexStr;
    return parseInt(hex.substring(0, 2), 16);
  }

  public get colG(): number {
    const hex = this.hexStr;
    return parseInt(hex.substring(2, 4), 16);
  }

  public get colB(): number {
    const hex = this.hexStr;
    return parseInt(hex.substring(4, 6), 16);
  }

  private inPtRect(pt: Point, rect: ColorRect): boolean {
    return (pt.x > rect.x && pt.x < (rect.x + rect.width) && pt.y > rect.y && pt.y < (rect.y + rect.height));
  }

  /**
   * @gotcha Reads pixels back from the context of the last `update`, so it does nothing before the first draw.
   * @gotcha A pick on the hue strip only changes the square's base colour; the chosen colour and `onChange` stay as is.
   */
  public onSelect(pt: Point): void {
    if (!this.ctx) return;

    if (this.inPtRect(pt, this.strip)) {
      const imageData = this.ctx.getImageData(pt.x, pt.y, 1, 1).data;
      this.color.base = '#' + ((1 << 24) + (imageData[0] << 16) + (imageData[1] << 8) + imageData[2]).toString(16).slice(1);
      this.needsUpdate = true;
    } else if (this.inPtRect(pt, this.picker)) {
      const imageData = this.ctx.getImageData(pt.x, pt.y, 1, 1).data;
      this.color.hex = '#' + ((1 << 24) + (imageData[0] << 16) + (imageData[1] << 8) + imageData[2]).toString(16).slice(1);
      this.needsUpdate = true;
      if (this.onChange) this.onChange(this.color.hex);
    }
  }

  private drawPicker(ctx: CanvasRenderingContext2D): void {
    if (!this.grdWhite) this.createGradients(ctx);

    ctx.fillStyle = this.color.base;
    ctx.fillRect(this.picker.x, this.picker.y, this.picker.width, this.picker.height);

    ctx.fillStyle = this.grdWhite!;
    ctx.fillRect(this.picker.x, this.picker.y, this.picker.width, this.picker.height);

    ctx.fillStyle = this.grdBlack!;
    ctx.fillRect(this.picker.x, this.picker.y, this.picker.width, this.picker.height);
  }

  private drawStrip(ctx: CanvasRenderingContext2D): void {
    if (!this.grdStrip) this.createGradients(ctx);

    ctx.fillStyle = this.grdStrip!;
    ctx.fillRect(this.strip.x, this.strip.y, this.strip.width, this.strip.height);
  }

  public update(ctx: CanvasRenderingContext2D): void {
    this.ctx = ctx;
    this.drawPicker(ctx);
    this.drawStrip(ctx);
    ctx.fillStyle = this.color.hex;
    ctx.fillRect(this.color.x, this.color.y, this.color.width, this.color.height);
    ctx.fillStyle = '#fff';
    ctx.font = this.font;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(this.color.hex, this.hex.x, this.hex.y);
  }
}
