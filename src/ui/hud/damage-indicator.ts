/**
 * DamageIndicator - a red wedge on the screen edge toward the damage source, over a light
 * red wash. Each flash fades out and removes itself, so rapid hits stack cleanly.
 */

const FADE_MS = 650;
/** Half-width of the directional wedge in degrees. */
const WEDGE_HALF_DEG = 55;
const RING_MASK = 'radial-gradient(ellipse at center, transparent 48%, black 78%, black 100%)';

export class DamageIndicator {
  private readonly flashes = new Set<HTMLElement>();

  constructor(private readonly container: HTMLElement) {
    this.container.style.position = 'relative';
  }

  /**
   * Flash toward the damage source.
   * @param directionAngle Radians: 0 = top of screen, +CCW (math convention).
   */
  public flash(directionAngle: number): void {
    const flash = document.createElement('div');
    flash.style.cssText = 'position: absolute; inset: 0; pointer-events: none; z-index: 9998; overflow: hidden;';

    const wash = document.createElement('div');
    wash.style.cssText = `position: absolute; inset: 0;
      background: radial-gradient(ellipse at center, transparent 50%, rgba(140, 0, 0, 0.22) 100%);`;

    // conic-gradient 0deg is the top and turns clockwise; the angle is counter-clockwise.
    const centerDeg = (-directionAngle * 180) / Math.PI;
    const half = WEDGE_HALF_DEG;
    const wedge = document.createElement('div');
    wedge.style.cssText = `position: absolute; inset: 0;
      background: conic-gradient(from ${centerDeg - half}deg at 50% 50%,
        transparent 0deg,
        rgba(255, 40, 40, 0.95) ${half * 0.35}deg,
        rgba(220, 20, 20, 0.85) ${half}deg,
        rgba(255, 40, 40, 0.95) ${half * 1.65}deg,
        transparent ${half * 2}deg,
        transparent 360deg);
      -webkit-mask-image: ${RING_MASK};
      mask-image: ${RING_MASK};`;

    flash.append(wash, wedge);
    this.container.appendChild(flash);
    this.flashes.add(flash);

    const fade = flash.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, easing: 'ease-out', fill: 'forwards' });
    void fade.finished.then(() => this.remove(flash), () => this.remove(flash));
  }

  public destroy(): void {
    for (const flash of this.flashes) flash.remove();
    this.flashes.clear();
  }

  private remove(flash: HTMLElement): void {
    flash.remove();
    this.flashes.delete(flash);
  }
}
