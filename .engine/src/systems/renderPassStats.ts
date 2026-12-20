/**
 * Per-pass triangle and draw-call breakdown of a frame. `renderer.info` sums every pass of a frame (scene passes,
 * planar mirrors, shadow maps), so on its own it cannot say which pass to cut. Sampling wraps the passes that
 * re-render the scene and books each one's share of the `renderer.info` counters under a label.
 *
 * @remarks
 * Samples nest: a shadow map or mirror pass renders inside the scene pass that triggered it, and each label gets
 * only its own share (the parent's delta minus its children's). A frame ends when `renderer.info.reset()` runs (the
 * game and editor loops call it once per frame); {@link readRenderPassStats} then returns that finished frame until
 * the next one draws, or the frame in progress when read straight after rendering it.
 *
 * @gotcha Counts only what is sampled: `PassNode` scene passes, shadow maps and planar mirrors once
 * {@link installRenderPassSampling} ran, plus any {@link measureRenderPass} block. The summary books the rest of
 * `renderer.info` under `Other`.
 *
 * @module
 */
import { PassNode, ShadowNode } from 'three/webgpu';

import type { IGenesysRenderer } from '../render/IGenesysRenderer.js';
import type { NodeFrame } from 'three/webgpu';

/**
 * One pass's share of a frame's counters.
 *
 * @public
 */
export type RenderPassStat = {
  /** Pass label, such as `Scene`, `Planar Mirror`, `Shadow Map` or `Exclusion Mask`. */
  name: string;
  triangles: number;
  drawCalls: number;
  /** How many times the pass rendered in the frame (viewport panes, cascades and lights add up). */
  renders: number;
};

/**
 * A frame's totals with their per-pass split.
 *
 * @public
 */
export type RenderPassFrame = {
  /** Every triangle and draw call of the frame, sampled or not. */
  triangles: number;
  drawCalls: number;
  /** Sampled passes, biggest first; their sum is at most the totals. */
  passes: RenderPassStat[];
};

/** The counters this module reads; `renderer.info` of the WebGPU renderer (either back end). */
type RenderInfoLike = {
  render: { triangles: number; drawCalls?: number; calls?: number };
  reset(): void;
};

type RendererLike = { info: RenderInfoLike };

type OpenSample = { label: string; triangles: number; drawCalls: number; childTriangles: number; childDrawCalls: number };

type PassTotals = { triangles: number; drawCalls: number; renders: number };

class PassRecorder {
  public current = new Map<string, PassTotals>();
  public finished: RenderPassFrame | null = null;
  public readonly stack: OpenSample[] = [];

  constructor(private readonly info: RenderInfoLike) {
    const reset = info.reset.bind(info);
    info.reset = () => {
      this.finishFrame();
      reset();
    };
  }

  private drawCalls(): number {
    const render = this.info.render;
    return render.drawCalls ?? render.calls ?? 0;
  }

  public begin(label: string): void {
    this.stack.push({ label, triangles: this.info.render.triangles, drawCalls: this.drawCalls(), childTriangles: 0, childDrawCalls: 0 });
  }

  public end(): void {
    const sample = this.stack.pop();
    if (!sample) return;
    const triangles = Math.max(0, this.info.render.triangles - sample.triangles);
    const drawCalls = Math.max(0, this.drawCalls() - sample.drawCalls);
    let totals = this.current.get(sample.label);
    if (!totals) {
      totals = { triangles: 0, drawCalls: 0, renders: 0 };
      this.current.set(sample.label, totals);
    }
    totals.triangles += Math.max(0, triangles - sample.childTriangles);
    totals.drawCalls += Math.max(0, drawCalls - sample.childDrawCalls);
    // A pass that drew nothing was skipped (a shadow map inside a mirror pass, say).
    if (drawCalls > 0) totals.renders++;
    const parent = this.stack[this.stack.length - 1];
    if (parent) {
      parent.childTriangles += triangles;
      parent.childDrawCalls += drawCalls;
    }
  }

  /** A frame that drew nothing (a skipped editor frame) keeps the previous breakdown. */
  private finishFrame(): void {
    if (this.stack.length > 0) return;
    if (this.current.size === 0 && this.info.render.triangles === 0) return;
    this.finished = { triangles: this.info.render.triangles, drawCalls: this.drawCalls(), passes: toStats(this.current) };
    this.current.clear();
  }

  /** The frame in progress when read straight after it drew (before the reset), else the last finished one. */
  public read(): RenderPassFrame | null {
    if (this.current.size > 0) return { triangles: this.info.render.triangles, drawCalls: this.drawCalls(), passes: toStats(this.current) };
    return this.finished ? { ...this.finished, passes: this.finished.passes.map(stat => ({ ...stat })) } : null;
  }
}

function toStats(totals: ReadonlyMap<string, PassTotals>): RenderPassStat[] {
  const stats: RenderPassStat[] = [];
  for (const [name, entry] of totals) stats.push({ name, ...entry });
  return stats.sort((a, b) => b.triangles - a.triangles);
}

const recorders = new WeakMap<RenderInfoLike, PassRecorder>();

function recorderFor(renderer: RendererLike | null | undefined): PassRecorder | null {
  const info = renderer?.info;
  if (!info || typeof info.reset !== 'function' || typeof info.render?.triangles !== 'number') return null;
  let recorder = recorders.get(info);
  if (!recorder) {
    recorder = new PassRecorder(info);
    recorders.set(info, recorder);
  }
  return recorder;
}

/**
 * Runs `render` and books the counters it adds under `label` (minus nested samples).
 *
 * @internal
 */
export function measureRenderPass<T>(renderer: RendererLike | null | undefined, label: string, render: () => T): T {
  const recorder = recorderFor(renderer);
  if (!recorder) return render();
  recorder.begin(label);
  try {
    return render();
  } finally {
    recorder.end();
  }
}

/**
 * Totals and per-pass breakdown of the last frame `renderer` drew. The game and editor loops reset
 * `renderer.info` after every frame, so this is also the reliable source of a finished frame's totals. Null until a
 * sampled pass renders.
 *
 * @public
 */
export function readRenderPassFrame(renderer: IGenesysRenderer | null | undefined): RenderPassFrame | null {
  const info = (renderer?.asWebGPU() ?? renderer?.asWebGL())?.info as RenderInfoLike | undefined;
  return info ? recorders.get(info)?.read() ?? null : null;
}

/**
 * The per-pass breakdown of the last frame `renderer` drew, biggest first. Empty until a sampled pass renders.
 *
 * @public
 */
export function readRenderPassStats(renderer: IGenesysRenderer | null | undefined): RenderPassStat[] {
  return readRenderPassFrame(renderer)?.passes ?? [];
}

/**
 * Label for shadow-map renders.
 *
 * @internal @derived
 */
export const SHADOW_MAP_PASS_LABEL = 'Shadow Map';

let installed = false;

/**
 * Wraps `PassNode` and `ShadowNode` updates so every scene pass and shadow map is sampled. Idempotent.
 *
 * @internal
 */
export function installRenderPassSampling(): void {
  if (installed) return;
  installed = true;

  const passUpdateBefore = PassNode.prototype.updateBefore;
  PassNode.prototype.updateBefore = function (this: PassNode, frame: NodeFrame) {
    return measureRenderPass(frame.renderer as unknown as RendererLike, this.name || 'Pass', () => passUpdateBefore.call(this, frame));
  };

  const shadowUpdateBefore = ShadowNode.prototype.updateBefore;
  ShadowNode.prototype.updateBefore = function (this: ShadowNode, frame: NodeFrame) {
    return measureRenderPass(frame.renderer as unknown as RendererLike, SHADOW_MAP_PASS_LABEL, () => shadowUpdateBefore.call(this, frame));
  };
}
