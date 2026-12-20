/**
 * Horizontal slider drawn into a `CanvasUI` canvas, created by it for `slider` elements. Shows the value as text and
 * either a filled bar (`bar` true) or a knob on a thin track (`bar` false); `CanvasUI` feeds it ray positions.
 *
 * @remarks
 * `CanvasUI` builds it lazily on the first draw from the element's position, size, `min`/`max` and initial value from
 * `content`, sets `canvasui`, and forwards the config's `onChange`. While the trigger is held on a slider, every
 * frame's ray hit calls `setValueFromPos` in canvas pixels.
 *
 * @module
 */

interface SliderRect {
  x: number;
  y: number;
  width: number;
  height: number;
  font?: string;
}

/** @public @derived reachable */
export interface SliderRange {
  min: number;
  max: number;
}

/**
 * Horizontal slider drawn into a `CanvasUI` canvas, created by it for `slider` elements. Shows the value as text and
 * either a filled bar (`bar` true) or a knob on a thin track (`bar` false); `CanvasUI` feeds it ray positions.
 *
 * @public @derived reachable
 */
export class CanvasSlider {
  public min: number;
  public max: number;
  public value: number;
  public bar: boolean;
  public needsUpdate: boolean = false;
  public onChange?: (value: number) => void;
  /** @gotcha Needed to draw the bar or track; while unset, `update` renders only the value text. */
  public canvasui?: any; // Reference to parent CanvasUI instance

  private slider!: SliderRect;
  private text!: SliderRect;

  constructor(x: number, y: number, w: number, h: number, range: SliderRange = { min: 0, max: 1 }, value: number = 0.5, bar: boolean = true) {
    this.min = range.min;
    this.max = range.max;
    this.value = value;
    this.bar = bar;
    this.init(x, y, w, h);
  }

  private init(x: number, y: number, w: number, h: number): void {
    const left = w * 0.9;
    const gap = Math.max(w * 0.05, h * 0.05);
    const fontSize = h * 0.6;
    const radius = 15;

    if (this.bar) {
      this.slider = { x, y, width: w, height: h };
      this.text = { x: x + w * 0.1, y: y + h / 2, width: w * 0.15, height: h, font: `${fontSize}px sans-serif` };
    } else {
      this.slider = { x: x + radius, y, width: left - gap - 2 * radius, height: h };
      this.text = { x: left + x, y: y + h / 2, width: w - left, height: h, font: `${fontSize}px sans-serif` };
    }
  }

  /**
   * @gotcha Does not clamp: an `x` outside the slider gives a value outside `min`/`max`, and `onChange` fires on every
   * call.
   */
  public setValueFromPos(x: number): void {
    this.value = ((x - this.slider.x) / this.slider.width) * (this.max - this.min) + this.min;
    if (this.onChange) this.onChange(this.value);
  }

  private drawSlider(ctx: CanvasRenderingContext2D): void {
    if (this.canvasui) {
      if (this.bar) {
        ctx.fillStyle = '#444';
        this.canvasui.fillRoundedRect(this.slider.x, this.slider.y, this.slider.width, this.slider.height, 6);
        ctx.fillStyle = '#33f';
        const width = this.slider.width * (this.value - this.min) / (this.max - this.min);
        this.canvasui.fillRoundedRect(this.slider.x, this.slider.y, width, this.slider.height, 6);
      } else {
        const middle = this.slider.y + this.slider.height * 0.5;
        ctx.fillStyle = '#aaa';
        this.canvasui.fillRoundedRect(this.slider.x, middle - 3, this.slider.width, 6, 3);
        ctx.fillStyle = '#ee3';
        const posX = this.slider.x + this.slider.width * (this.value - this.min) / (this.max - this.min);
        ctx.beginPath();
        ctx.arc(posX, middle, 15, 0, 2 * Math.PI);
        ctx.fill();
      }
    }
  }

  public update(ctx: CanvasRenderingContext2D): void {
    this.drawSlider(ctx);
    ctx.font = this.text.font!;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.fillText(this.value.toFixed(2), this.text.x, this.text.y);
  }
}
