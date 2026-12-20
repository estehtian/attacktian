/**
 * Reduces a `PerformanceSnapshotV1` to the compact render-stats slice that MCP `getRenderStats` and screenshot
 * render stats return, with budget warnings. Pure (snapshot JSON in, summary out), so reports from other engine
 * builds work and tests need no GPU.
 *
 * @gotcha `summariseRenderStats` does not detect the device: without mobile or quality-tier options it uses the
 * desktop budget; spread `detectRenderStatsDevice` into the options.
 * @gotcha Budgets only produce warning entries in the summary; nothing is enforced or failed.
 *
 * @module
 */

import {
  detectDeviceProfile,
  QualityTier,
  type ResolvedQualityTier,
  resolveQualityTier,
} from '../utils/quality/QualityTier.js';

import {
  collectPerformanceSnapshot,
  type PerformanceSnapshotGpuMemory,
  type PerformanceSnapshotRender,
  type PerformanceSnapshotV1,
  readRenderStats,
} from './PerformanceSnapshot.js';
import { readRenderPassFrame, type RenderPassStat } from './renderPassStats.js';

import type { World } from '../game/World.js';
import type { IGenesysRenderer } from '../render/IGenesysRenderer.js';

/**
 * Draw-call and triangle budgets. Exceeding either gives a `render_budget_high` warning; budgets
 * never fail anything. Skills quote these values; change them here only.
 *
 * @public @derived reachable
 */
export const RENDER_BUDGETS = {
  desktop: { drawCalls: 1500, triangles: 3_000_000 },
  phone: { drawCalls: 300, triangles: 500_000 },
} as const;

/** @public @derived reachable */
export type RenderBudgetProfile = keyof typeof RENDER_BUDGETS;

/**
 * Rows in {@link RenderStatsSummary.topTextures}.
 *
 * @internal @derived
 */
export const RENDER_STATS_TOP_TEXTURES = 8;

/** @public @derived reachable */
export type RenderStatsWarning = {
  code: 'render_budget_high';
  message: string;
  metric: 'drawCalls' | 'triangles';
  value: number;
  limit: number;
  budgetProfile: RenderBudgetProfile;
};

/** @public @derived reachable */
export type RenderStatsTexture = {
  name: string;
  width: number;
  height: number;
  format: string;
  estimatedBytes: number;
  /** `material` rows come from scene materials; the others are live GPU textures (WebGPU only). */
  kind: 'material' | 'sampled' | 'renderTarget' | 'depth' | 'other';
  /** Root class and material slot, for material textures. */
  referencedBy?: string[];
};

/** @public */
export type RenderStatsCounts = Pick<PerformanceSnapshotRender, 'drawCalls' | 'triangles' | 'points' | 'lines' | 'geometries' | 'textures'>;

/** @public */
export type RenderStatsSummary = {
  rendererType: 'webgpu' | 'webgl' | 'unknown';
  /** The tier `auto` resolves to on this device (global override included); null when unknown. */
  qualityTier: ResolvedQualityTier | null;
  /** Phone when the device is mobile or the tier resolves to low; desktop otherwise. */
  budgetProfile: RenderBudgetProfile;
  budget: { drawCalls: number; triangles: number };
  playState: string | null;
  capturedAt: string | null;
  render: RenderStatsCounts;
  /**
   * Per-pass share of `render`, biggest first: `Scene`, `Planar Mirror`, `Shadow Map`, `Exclusion Mask` (editor)
   * and `Other` for anything not sampled. Empty when the renderer has no breakdown.
   */
  passes: RenderPassStat[];
  memory: {
    gpu: PerformanceSnapshotGpuMemory | null;
    jsHeapUsedMB: number | null;
  };
  /** Largest textures, biggest first, capped at `topTextureCount` (default {@link RENDER_STATS_TOP_TEXTURES}). */
  topTextures: RenderStatsTexture[];
  /** Textures of 1 MB or more before the cap. */
  topTexturesTotal: number;
  warnings: RenderStatsWarning[];
};

/**
 * The parts of a snapshot the summary reads (a JSON report from any engine build fits).
 *
 * @public @derived reachable
 */
export type RenderStatsSnapshotInput = Pick<PerformanceSnapshotV1, 'render' | 'memory'> & {
  meta?: Partial<PerformanceSnapshotV1['meta']>;
  capturedAt?: string;
};

/** @public @derived reachable */
export type RenderStatsDevice = {
  mobile: boolean;
  qualityTier: ResolvedQualityTier | null;
};

/** @public @derived reachable */
export type RenderStatsSummaryOptions = Partial<RenderStatsDevice> & {
  /** Forces the budget; otherwise derived from `mobile` and `qualityTier`. */
  budgetProfile?: RenderBudgetProfile;
  /** Replaces render counters (for example the counts read straight after a clean capture frame). */
  render?: Partial<RenderStatsCounts>;
  /** Per-pass breakdown of the same frame as `render` (see {@link readRenderPassStats}). */
  passes?: readonly RenderPassStat[];
  topTextureCount?: number;
};

/** Label of the remainder row in {@link RenderStatsSummary.passes}. */
const OTHER_PASS_LABEL = 'Other';

/**
 * Sampled passes plus an `Other` row for whatever part of the totals no sample covered.
 *
 * @internal
 */
export function summariseRenderPasses(
  passes: readonly RenderPassStat[],
  render: Pick<RenderStatsCounts, 'drawCalls' | 'triangles'>,
): RenderPassStat[] {
  if (passes.length === 0) return [];
  const rows = passes.map(pass => ({ ...pass }));
  const triangles = rows.reduce((sum, pass) => sum + pass.triangles, 0);
  const drawCalls = rows.reduce((sum, pass) => sum + pass.drawCalls, 0);
  const other = { name: OTHER_PASS_LABEL, triangles: Math.max(0, render.triangles - triangles), drawCalls: Math.max(0, render.drawCalls - drawCalls), renders: 0 };
  if (other.triangles > 0 || other.drawCalls > 0) rows.push(other);
  return rows.sort((a, b) => b.triangles - a.triangles);
}

/**
 * Phone budget for mobile devices and for the low tier; desktop otherwise.
 *
 * @internal @derived
 */
export function resolveRenderBudgetProfile(device: Partial<RenderStatsDevice>): RenderBudgetProfile {
  return device.mobile === true || device.qualityTier === QualityTier.Low ? 'phone' : 'desktop';
}

/**
 * `render_budget_high` warnings for counters above the profile's budget.
 *
 * @internal @derived
 */
export function evaluateRenderBudget(
  render: Pick<RenderStatsCounts, 'drawCalls' | 'triangles'>,
  budgetProfile: RenderBudgetProfile,
): RenderStatsWarning[] {
  const budget = RENDER_BUDGETS[budgetProfile];
  const warnings: RenderStatsWarning[] = [];
  if (render.drawCalls > budget.drawCalls) {
    warnings.push({
      code: 'render_budget_high',
      message: `${render.drawCalls} draw calls is above the ${budgetProfile} budget of ${budget.drawCalls}. Merge or instance repeated meshes, or cut far detail.`,
      metric: 'drawCalls',
      value: render.drawCalls,
      limit: budget.drawCalls,
      budgetProfile,
    });
  }
  if (render.triangles > budget.triangles) {
    warnings.push({
      code: 'render_budget_high',
      message: `${render.triangles} triangles is above the ${budgetProfile} budget of ${budget.triangles}. Lower mesh detail, add LODs or reduce scatter density.`,
      metric: 'triangles',
      value: render.triangles,
      limit: budget.triangles,
      budgetProfile,
    });
  }
  return warnings;
}

const finiteOr = (value: unknown, fallback: number): number =>
  (typeof value === 'number' && Number.isFinite(value) ? value : fallback);

function collectTopTextures(memory: RenderStatsSnapshotInput['memory'], limit: number): { rows: RenderStatsTexture[]; total: number } {
  const rows: RenderStatsTexture[] = [];
  for (const entry of memory.topTextures ?? []) {
    rows.push({
      name: entry.name,
      width: entry.width,
      height: entry.height,
      format: entry.format,
      estimatedBytes: entry.estimatedBytes,
      kind: 'material',
      referencedBy: entry.referencedBy.slice(0, 4),
    });
  }
  // Live GPU textures add render targets and depth buffers; skip ones already listed by name.
  const seen = new Set(rows.map(row => row.name));
  for (const entry of memory.topGpuTextures ?? []) {
    if (seen.has(entry.name)) continue;
    rows.push({
      name: entry.name,
      width: entry.width,
      height: entry.height,
      format: entry.format,
      estimatedBytes: entry.estimatedBytes,
      kind: entry.kind,
    });
  }
  rows.sort((a, b) => b.estimatedBytes - a.estimatedBytes);
  const total = Math.max(memory.topTexturesTotal ?? 0, memory.topGpuTexturesTotal ?? 0, rows.length);
  return { rows: rows.slice(0, Math.max(0, limit)), total };
}

/**
 * Pure: turns a performance snapshot (or report JSON) into the MCP render stats slice.
 *
 * @public
 */
export function summariseRenderStats(
  snapshot: RenderStatsSnapshotInput,
  options: RenderStatsSummaryOptions = {},
): RenderStatsSummary {
  const render: RenderStatsCounts = {
    drawCalls: finiteOr(options.render?.drawCalls, finiteOr(snapshot.render.drawCalls, 0)),
    triangles: finiteOr(options.render?.triangles, finiteOr(snapshot.render.triangles, 0)),
    points: finiteOr(options.render?.points, finiteOr(snapshot.render.points, 0)),
    lines: finiteOr(options.render?.lines, finiteOr(snapshot.render.lines, 0)),
    geometries: finiteOr(options.render?.geometries, finiteOr(snapshot.render.geometries, 0)),
    textures: finiteOr(options.render?.textures, finiteOr(snapshot.render.textures, 0)),
  };
  const qualityTier = options.qualityTier ?? null;
  const budgetProfile = options.budgetProfile ?? resolveRenderBudgetProfile({ mobile: options.mobile, qualityTier });
  const textures = collectTopTextures(snapshot.memory, options.topTextureCount ?? RENDER_STATS_TOP_TEXTURES);
  const renderer = snapshot.meta?.renderer;
  return {
    rendererType: renderer === 'webgpu' || renderer === 'webgl' ? renderer : 'unknown',
    qualityTier,
    budgetProfile,
    budget: { ...RENDER_BUDGETS[budgetProfile] },
    playState: snapshot.meta?.playState ?? null,
    capturedAt: snapshot.capturedAt ?? null,
    render,
    passes: summariseRenderPasses(options.passes ?? [], render),
    memory: {
      gpu: snapshot.memory.gpu ?? null,
      jsHeapUsedMB: snapshot.memory.jsHeapUsedMB ?? null,
    },
    topTextures: textures.rows,
    topTexturesTotal: textures.total,
    warnings: evaluateRenderBudget(render, budgetProfile),
  };
}

/**
 * Device facts for the budget: mobile flag and the tier `auto` resolves to with this renderer.
 *
 * @public
 */
export function detectRenderStatsDevice(renderer: IGenesysRenderer | null | undefined): RenderStatsDevice {
  const profile = detectDeviceProfile(renderer ?? null);
  return { mobile: profile.mobile, qualityTier: resolveQualityTier(QualityTier.Auto, profile) };
}

/**
 * Counters from `renderer.info`; read them straight after the frame you want to measure.
 *
 * @public
 */
export function readRendererStats(renderer: IGenesysRenderer): RenderStatsCounts {
  const stats = readRenderStats(renderer);
  return {
    drawCalls: stats.drawCalls,
    triangles: stats.triangles,
    points: stats.points,
    lines: stats.lines,
    geometries: stats.geometries,
    textures: stats.textures,
  };
}

/**
 * Collects a snapshot from `world` and summarises it for this device.
 *
 * @public
 */
export function collectRenderStatsSummary(
  world: World,
  options: Omit<RenderStatsSummaryOptions, 'mobile' | 'qualityTier'> = {},
): RenderStatsSummary {
  const topTextureCount = options.topTextureCount ?? RENDER_STATS_TOP_TEXTURES;
  const snapshot = collectPerformanceSnapshot(world, { maxTextureEntries: topTextureCount });
  const renderer = world.getRenderer();
  // The loops reset renderer.info after each frame; the pass recorder keeps the last frame's totals.
  const frame = readRenderPassFrame(renderer);
  return summariseRenderStats(snapshot, {
    ...detectRenderStatsDevice(renderer),
    ...(frame ? { passes: frame.passes, render: { drawCalls: frame.drawCalls, triangles: frame.triangles } } : {}),
    ...options,
    topTextureCount,
  });
}
