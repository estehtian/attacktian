/**
 * Builds a compact JSON performance report (render, memory, timing, simulation, network, issues) from a live `World`.
 * Sections are collected independently, and `issues` is derived from fixed thresholds.
 *
 * @gotcha `timing` is absent unless the profiler is enabled or `insightsCapture` is passed; an info issue says so.
 * @gotcha Texture rows list only textures of at least 1 MB with estimated sizes; `maxTextureEntries` caps the rows.
 *
 * @remarks
 * `GameLoop` calls it for the perf.snapshot console command, and `collectRenderStatsSummary` reuses it. JSON size
 * grows with the texture lists. `topGpuTextures` is filled on WebGPU only.
 *
 * @module
 */

import * as THREE from 'three';

import { InfoNode } from '../entities/InfoNode.js';
import { PrimitiveNode } from '../nodes/PrimitiveNode.js';
import { SceneNode } from '../nodes/SceneNode.js';
import { isBrowser } from '../utils/BrowserEnvironment.js';
import { logger } from '../utils/Logger.js';

import { ClassRegistry } from './ClassRegistry.js';

import type { PlayState } from '../game/Playable.js';
import type { World } from '../game/World.js';
import type { PhysicsPerformanceStats } from '../physics/PhysicsEngine.js';
import type { IGenesysRenderer } from '../render/IGenesysRenderer.js';
import type { WebGPURenderer } from 'three/webgpu';

const SCHEMA_VERSION = 1 as const;
const PROFILER_SAMPLE_WINDOW = 120;
const TOP_CLASS_COUNT = 15;
const MIN_TEXTURE_BYTES = 1 * 1024 * 1024; // 1 MB — catches all noteworthy textures regardless of format

const THRESHOLDS = {
  frameBudgetPercent: 50,
  drawCalls: 500,
  triangles: 1_000_000,
  tickStormMs: 5,
  tickStormRootCount: 100,
  physicsStepMs: 8,
  physicsBodies: 200,
  collisionEventsPerFrame: 500,
  netBytesPerSecond: 100_000,
  idleTickerRatio: 0.2,
  gpuMemoryBytes: 512 * 1024 * 1024,
  gpuMemoryCriticalBytes: 1024 * 1024 * 1024,
  textureMemoryBytes: 256 * 1024 * 1024,
  renderTargetMemoryBytes: 128 * 1024 * 1024,
  programCount: 200,
  singleTextureLargeBytes: 32 * 1024 * 1024,
} as const;

/** Default budgets the snapshot uses to raise issues. Exposed so tools can apply stricter tiers. */
export const PERFORMANCE_THRESHOLDS = THRESHOLDS;

/** @public */
export type PerformanceIssueSeverity = 'info' | 'warning' | 'critical';
/** @public */
export type PerformanceIssueCategory = 'timing' | 'render' | 'simulation' | 'physics' | 'network' | 'memory';

/** @public */
export interface PerformanceIssue {
  id: string;
  severity: PerformanceIssueSeverity;
  category: PerformanceIssueCategory;
  message: string;
  suggestion: string;
}

/** @public */
export interface ProfilerScopeStats {
  label: string;
  samples: number;
  /** Inclusive (total) average time in ms — includes child scopes. */
  avg: number;
  min: number;
  max: number;
  p95: number;
  /** Exclusive (self) average time in ms — time in this scope minus child scopes. */
  selfAvg?: number;
  selfMin?: number;
  selfMax?: number;
  selfP95?: number;
  /** Average number of times this scope is entered per frame. */
  callsPerFrame?: number;
}

/** Raw shape from THREE.ProfilerService.exportJSON() — includes fields we strip from output. */
interface RawProfilerScopeStats extends ProfilerScopeStats {
  frameBudget?: number;
  selfFrameBudget?: number;
  /** Uncapped invocation count from ProfilerService, used to derive callsPerFrame. */
  totalInvocations?: number;
}

function sanitizeScopeStats(raw: RawProfilerScopeStats): ProfilerScopeStats {
  return {
    label: raw.label,
    samples: raw.samples,
    avg: raw.avg,
    min: raw.min,
    max: raw.max,
    p95: raw.p95,
    selfAvg: raw.selfAvg,
    selfMin: raw.selfMin,
    selfMax: raw.selfMax,
    selfP95: raw.selfP95,
  };
}

/** @public */
export interface PerformanceSnapshotMeta {
  gameId?: string;
  mapName?: string;
  renderer: 'webgl' | 'webgpu' | 'unknown';
  playState: PlayState;
  fps?: number;
}

/** @public */
export interface PerformanceSnapshotRender {
  drawCalls: number;
  triangles: number;
  points: number;
  lines: number;
  geometries: number;
  textures: number;
  programs?: number;
}

/** @public */
export interface PerformanceSnapshotWorld {
  rootCount: number;
  rootsByClass: { className: string; count: number }[];
}

/** @public */
export interface GpuMemoryBucket {
  count: number;
  sizeBytes?: number;
}

/** @public */
export interface PerformanceSnapshotGpuMemory {
  totalBytes?: number;
  attributes?: GpuMemoryBucket;
  geometries: GpuMemoryBucket;
  indexAttributes?: GpuMemoryBucket;
  indirectStorageAttributes?: GpuMemoryBucket;
  programs: GpuMemoryBucket;
  readbackBuffers?: GpuMemoryBucket;
  /** Render-target color attachments (and similar); `count` is live RenderTarget objects from the renderer. */
  renderTargets?: GpuMemoryBucket;
  /** Depth/stencil attachments created for render targets and the default framebuffer. */
  depthTextures?: GpuMemoryBucket;
  storageAttributes?: GpuMemoryBucket;
  /** Sampled/material textures (excludes render targets and depth attachments). */
  textures: GpuMemoryBucket;
  otherTextures?: GpuMemoryBucket;
  uniformBuffers?: GpuMemoryBucket;
}

/** @public */
export type PerformanceSnapshotGpuTextureKind = 'sampled' | 'renderTarget' | 'depth' | 'other';

/**
 * Live GPU texture from the renderer, including render targets and depth buffers.
 *
 * @public
 */
export interface PerformanceSnapshotGpuTextureEntry {
  kind: PerformanceSnapshotGpuTextureKind;
  name: string;
  width: number;
  height: number;
  format: string;
  estimatedBytes: number;
  mipmaps: boolean;
  faces: number;
  depth?: number;
}

/** @public */
export interface PerformanceSnapshotTextureEntry {
  /** `texture.name` when set by the loader, otherwise `texture.uuid`. */
  name: string;
  width: number;
  height: number;
  /** Human-readable format label: "BC7", "RGBA8", "RGBA16F", "ASTC4x4", etc. */
  format: string;
  estimatedBytes: number;
  mipmaps: boolean;
  /** 1 for 2-D textures, 6 for cube maps. */
  faces: number;
  /** Depth for DataArrayTexture / Data3DTexture; absent for 2-D. */
  depth?: number;
  /** Root class (+ material slot) references, e.g. "RockActor (map)". */
  referencedBy: string[];
}

/** @public */
export interface PerformanceSnapshotMemory {
  jsHeapUsedMB?: number;
  gpu?: PerformanceSnapshotGpuMemory;
  /** Material textures from the scene graph (asset paths and owners). WebGL/WebGPU. */
  topTextures?: PerformanceSnapshotTextureEntry[];
  /** Textures ≥1 MB before any `maxTextureEntries` cap on the snapshot. */
  topTexturesTotal?: number;
  /** All live GPU textures from the renderer (includes render targets and depth). WebGPU only. */
  topGpuTextures?: PerformanceSnapshotGpuTextureEntry[];
  topGpuTexturesTotal?: number;
}

/**
 * Aggregate statistics derived from per-frame timing entries (e.g. WebGPU Inspector
 * "frame N" labels). These are separated from function scopes to avoid polluting the
 * scopes table with one-sample-per-frame entries.
 *
 * @public
 */
export interface FrameTimingStats {
  /** Total number of frame samples observed. */
  frameCount: number;
  avgMs: number;
  minMs: number;
  maxMs: number;
  p95Ms: number;
  /** Number of frames that exceeded the 60 fps budget (16.67 ms). */
  slowFrames: number;
}

/** @public */
export interface PerformanceSnapshotTiming {
  profiler: {
    enabled: boolean;
    profile: 'full' | 'stats';
    sampleWindow: number;
  };
  /** Aggregate frame-timing stats (derived from per-frame "frame N" profiler labels). */
  frameStats?: FrameTimingStats;
  /** Function/method scope stats — per-label avg, p95, min, max, self time. */
  scopes: ProfilerScopeStats[];
  /** GPU scope stats resolved asynchronously from renderer timestamp queries. */
  gpuScopes?: ProfilerScopeStats[];
  frameTimeMs?: number;
}

/** @public */
export interface PerformanceSnapshotSimulation {
  physics?: PhysicsPerformanceStats;
  timers?: { activeTimers: number };
  tweens?: { activeTweens: number };
  tickAudit?: {
    rootsTicking: number;
    componentsWithTickOverride: { className: string; count: number }[];
  };
  idleTickerCount?: number;
}

/** @public */
export interface PerformanceNetworkSnapshot {
  numReplicatedEntities: number;
  numClientsInSession: number;
  bytesSentPerSecond: number;
  bytesReceivedPerSecond: number;
  numIncomingRPCs: number;
  numOutgoingRPCs: number;
  serverRttMs: number | null;
}

/** @public */
export interface PerformanceSnapshotV1 {
  schemaVersion: 1;
  capturedAt: string;
  meta: PerformanceSnapshotMeta;
  render: PerformanceSnapshotRender;
  world: PerformanceSnapshotWorld;
  memory: PerformanceSnapshotMemory;
  timing?: PerformanceSnapshotTiming;
  simulation?: PerformanceSnapshotSimulation;
  network?: PerformanceNetworkSnapshot;
  issues: PerformanceIssue[];
}

export interface PerformanceSnapshotOptions {
  gameId?: string;
  mapName?: string;
  fps?: number;
  /**
   * Max rows in `topTextures` and `topGpuTextures`. Omit for no limit (all textures ≥1 MB).
   * Set to a positive integer to cap JSON size (for example `30` for agent-friendly exports).
   */
  maxTextureEntries?: number;
  /** Insights window length recorded on the report. Defaults to 120. */
  sampleWindow?: number;
  /**
   * Bounded stats captured by fill-and-freeze. When set, the report uses these rows
   * even if the live profiler has stopped or kept recording for a Trace.
   */
  insightsCapture?: {
    sampleWindow: number;
    profile: 'full' | 'stats';
    cpu: readonly object[];
    gpu: readonly object[];
  };
}

/** WebGPU-style memory info from renderer.info.memory. */
interface WebGpuMemoryInfo {
  geometries: number;
  textures: number;
  attributes: number;
  indexAttributes: number;
  storageAttributes: number;
  indirectStorageAttributes: number;
  readbackBuffers: number;
  programs: number;
  renderTargets: number;
  total: number;
  texturesSize: number;
  attributesSize: number;
  indexAttributesSize: number;
  storageAttributesSize: number;
  indirectStorageAttributesSize: number;
  readbackBuffersSize: number;
  programsSize: number;
  uniformBuffers: number;
  uniformBuffersSize: number;
}

function gpuBucket(count: number, sizeBytes?: number): GpuMemoryBucket {
  return sizeBytes !== undefined ? { count, sizeBytes } : { count };
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function readGpuMemoryStats(renderer: IGenesysRenderer): PerformanceSnapshotGpuMemory | undefined {
  const webgpu = renderer.asWebGPU();
  if (webgpu) {
    const m = webgpu.info.memory as WebGpuMemoryInfo;
    const base: PerformanceSnapshotGpuMemory = {
      totalBytes: m.total,
      attributes: gpuBucket(m.attributes, m.attributesSize),
      geometries: { count: m.geometries },
      indexAttributes: gpuBucket(m.indexAttributes, m.indexAttributesSize),
      indirectStorageAttributes: gpuBucket(m.indirectStorageAttributes, m.indirectStorageAttributesSize),
      programs: gpuBucket(m.programs, m.programsSize),
      readbackBuffers: gpuBucket(m.readbackBuffers, m.readbackBuffersSize),
      renderTargets: { count: m.renderTargets },
      storageAttributes: gpuBucket(m.storageAttributes, m.storageAttributesSize),
      textures: gpuBucket(m.textures, m.texturesSize),
      uniformBuffers: m.uniformBuffers !== undefined
        ? gpuBucket(m.uniformBuffers, m.uniformBuffersSize)
        : undefined,
    };
    return applyWebGpuLiveTextureBreakdown(webgpu, base);
  }

  const webgl = renderer.asWebGL();
  if (webgl) {
    const m = webgl.info.memory;
    const programCount = webgl.info.programs?.length ?? 0;
    return {
      geometries: { count: m.geometries },
      textures: { count: m.textures },
      programs: { count: programCount },
    };
  }

  return undefined;
}

/** Draw and memory counters from `renderer.info` since its last reset. */
export function readRenderStats(renderer: IGenesysRenderer): PerformanceSnapshotRender {
  const native = renderer.asWebGL() ?? renderer.asWebGPU();
  if (!native) {
    return {
      drawCalls: 0,
      triangles: 0,
      points: 0,
      lines: 0,
      geometries: 0,
      textures: 0,
    };
  }

  const isWebGL = renderer.asWebGL() !== null;
  const renderInfo = native.info.render;
  const memoryInfo = native.info.memory;

  return {
    drawCalls: isWebGL ? renderInfo.calls : (renderInfo as { drawCalls?: number }).drawCalls ?? 0,
    triangles: renderInfo.triangles,
    points: renderInfo.points,
    lines: renderInfo.lines,
    geometries: memoryInfo.geometries,
    textures: memoryInfo.textures,
    programs: 'programs' in memoryInfo ? memoryInfo.programs : undefined,
  };
}

// ─── texture VRAM estimation ─────────────────────────────────────────────────

/** Compressed-format block descriptor: [blockWidth, blockHeight, bytesPerBlock, label]. */
type BlockDesc = readonly [number, number, number, string];

const COMPRESSED_FORMAT_TABLE: Readonly<Record<number, BlockDesc>> = {
  // S3TC / BC
  [THREE.RGB_S3TC_DXT1_Format]:  [4, 4, 8,  'BC1'],
  [THREE.RGBA_S3TC_DXT1_Format]: [4, 4, 8,  'BC1a'],
  [THREE.RGBA_S3TC_DXT3_Format]: [4, 4, 16, 'BC2'],
  [THREE.RGBA_S3TC_DXT5_Format]: [4, 4, 16, 'BC3'],
  // RGTC
  [THREE.RED_RGTC1_Format]:            [4, 4, 8,  'BC4'],
  [THREE.SIGNED_RED_RGTC1_Format]:     [4, 4, 8,  'BC4s'],
  [THREE.RED_GREEN_RGTC2_Format]:      [4, 4, 16, 'BC5'],
  [THREE.SIGNED_RED_GREEN_RGTC2_Format]: [4, 4, 16, 'BC5s'],
  // BPTC
  [THREE.RGBA_BPTC_Format]:            [4, 4, 16, 'BC7'],
  [THREE.RGB_BPTC_SIGNED_Format]:      [4, 4, 16, 'BC6H'],
  [THREE.RGB_BPTC_UNSIGNED_Format]:    [4, 4, 16, 'BC6H'],
  // ETC
  [THREE.RGB_ETC1_Format]:             [4, 4, 8,  'ETC1'],
  [THREE.RGB_ETC2_Format]:             [4, 4, 8,  'ETC2'],
  [THREE.RGBA_ETC2_EAC_Format]:        [4, 4, 16, 'ETC2-RGBA'],
  // EAC
  [THREE.R11_EAC_Format]:              [4, 4, 8,  'EAC-R11'],
  [THREE.SIGNED_R11_EAC_Format]:       [4, 4, 8,  'EAC-R11s'],
  [THREE.RG11_EAC_Format]:             [4, 4, 16, 'EAC-RG11'],
  [THREE.SIGNED_RG11_EAC_Format]:      [4, 4, 16, 'EAC-RG11s'],
  // PVRTC (minimum block covers 8×8 or 4×4 pixels regardless of actual content)
  [THREE.RGB_PVRTC_4BPPV1_Format]:     [4, 4, 8,  'PVRTC-RGB4'],
  [THREE.RGB_PVRTC_2BPPV1_Format]:     [8, 4, 8,  'PVRTC-RGB2'],
  [THREE.RGBA_PVRTC_4BPPV1_Format]:    [4, 4, 8,  'PVRTC-RGBA4'],
  [THREE.RGBA_PVRTC_2BPPV1_Format]:    [8, 4, 8,  'PVRTC-RGBA2'],
  // ASTC
  [THREE.RGBA_ASTC_4x4_Format]:   [4,  4,  16, 'ASTC4x4'],
  [THREE.RGBA_ASTC_5x4_Format]:   [5,  4,  16, 'ASTC5x4'],
  [THREE.RGBA_ASTC_5x5_Format]:   [5,  5,  16, 'ASTC5x5'],
  [THREE.RGBA_ASTC_6x5_Format]:   [6,  5,  16, 'ASTC6x5'],
  [THREE.RGBA_ASTC_6x6_Format]:   [6,  6,  16, 'ASTC6x6'],
  [THREE.RGBA_ASTC_8x5_Format]:   [8,  5,  16, 'ASTC8x5'],
  [THREE.RGBA_ASTC_8x6_Format]:   [8,  6,  16, 'ASTC8x6'],
  [THREE.RGBA_ASTC_8x8_Format]:   [8,  8,  16, 'ASTC8x8'],
  [THREE.RGBA_ASTC_10x5_Format]:  [10, 5,  16, 'ASTC10x5'],
  [THREE.RGBA_ASTC_10x6_Format]:  [10, 6,  16, 'ASTC10x6'],
  [THREE.RGBA_ASTC_10x8_Format]:  [10, 8,  16, 'ASTC10x8'],
  [THREE.RGBA_ASTC_10x10_Format]: [10, 10, 16, 'ASTC10x10'],
  [THREE.RGBA_ASTC_12x10_Format]: [12, 10, 16, 'ASTC12x10'],
  [THREE.RGBA_ASTC_12x12_Format]: [12, 12, 16, 'ASTC12x12'],
};

/**
 * Returns bytes-per-pixel for uncompressed texture formats.
 * Returns [bytesPerPixel, label].
 */
function uncompressedBytesPerPixel(format: number, type: number): [number, string] {
  // Determine channel count from format
  let channels: number;
  let fmtLabel: string;
  switch (format) {
    case THREE.RGBAFormat:         channels = 4; fmtLabel = 'RGBA'; break;
    case THREE.RGFormat:           channels = 2; fmtLabel = 'RG'; break;
    case THREE.RedFormat:          channels = 1; fmtLabel = 'R'; break;
    // Depth/stencil: treat as 1-channel for bytes purposes
    case THREE.DepthFormat:        channels = 1; fmtLabel = 'Depth'; break;
    case THREE.DepthStencilFormat: channels = 1; fmtLabel = 'DepthStencil'; break;
    default:
      // RGB / unknown — assume 4 channels (GPU padding)
      channels = 4; fmtLabel = 'RGBA';
  }

  let bytesPerChannel: number;
  let typeLabel: string;
  switch (type) {
    case THREE.UnsignedByteType:  bytesPerChannel = 1; typeLabel = '8'; break;
    case THREE.ByteType:          bytesPerChannel = 1; typeLabel = '8s'; break;
    case THREE.ShortType:         bytesPerChannel = 2; typeLabel = '16s'; break;
    case THREE.UnsignedShortType: bytesPerChannel = 2; typeLabel = '16'; break;
    case THREE.IntType:           bytesPerChannel = 4; typeLabel = '32s'; break;
    case THREE.UnsignedIntType:   bytesPerChannel = 4; typeLabel = '32'; break;
    case THREE.HalfFloatType:     bytesPerChannel = 2; typeLabel = '16F'; break;
    case THREE.FloatType:         bytesPerChannel = 4; typeLabel = '32F'; break;
    // Packed depth formats: UnsignedInt248 = 4 bytes total
    case THREE.UnsignedInt248Type: return [4, 'Depth24Stencil8'];
    default:                       bytesPerChannel = 1; typeLabel = '8';
  }

  return [channels * bytesPerChannel, `${fmtLabel}${typeLabel}`];
}

/**
 * Returns compressed-format block descriptor for `texture.format`, or `null`
 * for uncompressed textures.
 */
function getCompressedFormatDesc(format: number): BlockDesc | null {
  return COMPRESSED_FORMAT_TABLE[format] ?? null;
}

/** Returns the estimated GPU byte size of a single 2-D mip level for compressed formats. */
function compressedMipBytes(w: number, h: number, blockW: number, blockH: number, bytesPerBlock: number): number {
  return Math.ceil(w / blockW) * Math.ceil(h / blockH) * bytesPerBlock;
}

/** Loose image shape used to extract dimensions from texture.image (typed as {} in Three.js). */
type TextureImageDims = { width?: number; height?: number; depth?: number };

/** Returns the estimated total GPU memory (bytes) for a texture including mipmaps. */
function estimateTextureBytes(texture: THREE.Texture): number {
  const img = texture.image as TextureImageDims | null | undefined;
  const w = img?.width ?? 0;
  const h = img?.height ?? 0;
  if (w === 0 || h === 0) {
    return 0;
  }

  const faces = (texture as THREE.CubeTexture).isCubeTexture ? 6 : 1;
  const depth = (texture as THREE.DataArrayTexture).isDataArrayTexture
    ? ((texture as THREE.DataArrayTexture).image as TextureImageDims | null | undefined)?.depth ?? 1
    : (texture as THREE.Data3DTexture).isData3DTexture
      ? ((texture as THREE.Data3DTexture).image as TextureImageDims | null | undefined)?.depth ?? 1
      : 1;

  const compressedDesc = (texture as THREE.CompressedTexture).isCompressedTexture
    ? getCompressedFormatDesc(texture.format)
    : null;

  let baseBytes: number;
  if (compressedDesc) {
    const [blockW, blockH, bytesPerBlock] = compressedDesc;
    // Use actual mip data when available (CompressedTexture stores mipmaps array)
    const mips: { width: number; height: number }[] =
      (texture as THREE.CompressedTexture).mipmaps ?? [];
    if (mips.length > 0) {
      baseBytes = mips.reduce((sum, mip) => sum + compressedMipBytes(mip.width, mip.height, blockW, blockH, bytesPerBlock), 0);
    } else {
      // No mip data — approximate with base level * 4/3 for a full chain
      const base = compressedMipBytes(w, h, blockW, blockH, bytesPerBlock);
      baseBytes = texture.generateMipmaps ? Math.ceil(base * 4 / 3) : base;
    }
  } else {
    const [bytesPerPixel] = uncompressedBytesPerPixel(texture.format, texture.type);
    const base = w * h * bytesPerPixel;
    baseBytes = texture.generateMipmaps ? Math.ceil(base * 4 / 3) : base;
  }

  return baseBytes * faces * depth;
}

/** Returns a human-readable format label for a texture. */
function textureFormatLabel(texture: THREE.Texture): string {
  const compressedDesc = (texture as THREE.CompressedTexture).isCompressedTexture
    ? getCompressedFormatDesc(texture.format)
    : null;
  if (compressedDesc) {
    return compressedDesc[3];
  }
  const [, label] = uncompressedBytesPerPixel(texture.format, texture.type);
  return label;
}

interface RendererInfoWithMap {
  memoryMap?: WeakMap<THREE.Texture, number>;
}

interface TexturesComponent {
  /** Before three r187: every texture with GPU data. */
  _textures?: Set<THREE.Texture>;
  /** Three r187: weak references to every texture and render target with GPU data. */
  _tracked?: Set<WeakRef<object>>;
}

interface WebGpuRendererInternals {
  _textures?: TexturesComponent;
}

/**
 * The textures that hold GPU data now, or null when the renderer internals differ. Render targets are skipped: their
 * textures are tracked on their own.
 *
 * @internal
 */
export function liveGpuTextures(renderer: WebGPURenderer): THREE.Texture[] | null {
  const textures = (renderer as unknown as WebGpuRendererInternals)._textures;
  if (textures?._textures) return [...textures._textures];
  if (!textures?._tracked) return null;
  const live: THREE.Texture[] = [];
  for (const ref of textures._tracked) {
    const object = ref.deref() as (THREE.Texture & { isTexture?: boolean }) | undefined;
    if (object?.isTexture === true) live.push(object);
  }
  return live;
}

function classifyLiveGpuTexture(texture: THREE.Texture): PerformanceSnapshotGpuTextureKind {
  const flags = texture as THREE.Texture & {
    isDepthTexture?: boolean;
    isRenderTargetTexture?: boolean;
    isFramebufferTexture?: boolean;
    isStorageTexture?: boolean;
    isExternalTexture?: boolean;
  };
  if (flags.isDepthTexture) {
    return 'depth';
  }
  if (flags.isRenderTargetTexture || flags.isFramebufferTexture) {
    return 'renderTarget';
  }
  if (flags.isStorageTexture || flags.isExternalTexture) {
    return 'other';
  }
  return 'sampled';
}

function trackedTextureBytes(renderer: WebGPURenderer, texture: THREE.Texture): number {
  const tracked = (renderer.info as RendererInfoWithMap).memoryMap?.get(texture);
  if (tracked !== undefined) {
    return tracked;
  }
  return estimateTextureBytes(texture);
}

function accumulateGpuTextureBucket(bucket: GpuMemoryBucket, bytes: number): void {
  bucket.count += 1;
  bucket.sizeBytes = (bucket.sizeBytes ?? 0) + bytes;
}

function applyWebGpuLiveTextureBreakdown(
  renderer: WebGPURenderer,
  base: PerformanceSnapshotGpuMemory,
): PerformanceSnapshotGpuMemory {
  const live = liveGpuTextures(renderer);
  if (!live?.length) {
    return base;
  }

  const sampled: GpuMemoryBucket = { count: 0, sizeBytes: 0 };
  const renderTarget: GpuMemoryBucket = { count: 0, sizeBytes: 0 };
  const depth: GpuMemoryBucket = { count: 0, sizeBytes: 0 };
  const other: GpuMemoryBucket = { count: 0, sizeBytes: 0 };

  for (const texture of live) {
    const bytes = trackedTextureBytes(renderer, texture);
    switch (classifyLiveGpuTexture(texture)) {
      case 'depth':
        accumulateGpuTextureBucket(depth, bytes);
        break;
      case 'renderTarget':
        accumulateGpuTextureBucket(renderTarget, bytes);
        break;
      case 'other':
        accumulateGpuTextureBucket(other, bytes);
        break;
      default:
        accumulateGpuTextureBucket(sampled, bytes);
        break;
    }
  }

  return {
    ...base,
    textures: sampled,
    renderTargets: {
      count: base.renderTargets?.count ?? 0,
      sizeBytes: renderTarget.sizeBytes,
    },
    depthTextures: depth.count > 0 ? depth : undefined,
    otherTextures: other.count > 0 ? other : undefined,
  };
}

interface LiveGpuTextureSnapshotResult {
  entries: PerformanceSnapshotGpuTextureEntry[];
  total: number;
}

function limitTextureEntries<T>(items: T[], maxTextureEntries?: number): T[] {
  if (maxTextureEntries === undefined || maxTextureEntries <= 0) {
    return items;
  }
  return items.slice(0, maxTextureEntries);
}

function liveGpuTextureDisplayName(texture: THREE.Texture): string {
  const assetPath = texture.userData.assetPath as string | undefined;
  if (assetPath) {
    return assetPath;
  }
  if (texture.name.length > 0) {
    return texture.name;
  }
  return texture.uuid;
}

function collectLiveGpuTextureSnapshot(
  renderer: WebGPURenderer,
  maxTextureEntries?: number,
): LiveGpuTextureSnapshotResult | null {
  const live = liveGpuTextures(renderer);
  if (!live?.length) {
    return null;
  }

  const rows: { texture: THREE.Texture; bytes: number; kind: PerformanceSnapshotGpuTextureKind }[] = [];
  for (const texture of live) {
    const bytes = trackedTextureBytes(renderer, texture);
    if (bytes < MIN_TEXTURE_BYTES) {
      continue;
    }
    rows.push({ texture, bytes, kind: classifyLiveGpuTexture(texture) });
  }
  rows.sort((a, b) => b.bytes - a.bytes);

  const entries = limitTextureEntries(rows, maxTextureEntries).map(({ texture, bytes, kind }) => {
    const img = texture.image as TextureImageDims | null | undefined;
    const w = img?.width ?? texture.width ?? 0;
    const h = img?.height ?? texture.height ?? 0;
    const isCube = (texture as THREE.CubeTexture).isCubeTexture;
    const depth = (texture as THREE.DataArrayTexture).isDataArrayTexture
      ? ((texture as THREE.DataArrayTexture).image as TextureImageDims | null | undefined)?.depth
      : (texture as THREE.Data3DTexture).isData3DTexture
        ? ((texture as THREE.Data3DTexture).image as TextureImageDims | null | undefined)?.depth
        : undefined;
    const entry: PerformanceSnapshotGpuTextureEntry = {
      kind,
      name: liveGpuTextureDisplayName(texture),
      width: w,
      height: h,
      format: textureFormatLabel(texture),
      estimatedBytes: bytes,
      mipmaps: texture.generateMipmaps || ((texture as THREE.CompressedTexture).mipmaps?.length ?? 0) > 1,
      faces: isCube ? 6 : 1,
    };
    if (depth !== undefined) {
      entry.depth = depth;
    }
    return entry;
  });

  return { entries, total: rows.length };
}

function sumEstimatedTextureBytes(entries: ReadonlyArray<{ estimatedBytes: number }>): number {
  return entries.reduce((sum, entry) => sum + entry.estimatedBytes, 0);
}

function formatTextureDimensions(
  width: number,
  height: number,
  faces: number,
  depth?: number,
): string {
  if (faces === 6) {
    return `${width}×${height} ×6`;
  }
  if (depth !== undefined) {
    return `${width}×${height}×${depth}`;
  }
  return `${width}×${height}`;
}

/** Known material texture slot names. Used for generic slot scanning. */
const MATERIAL_TEXTURE_SLOTS: ReadonlyArray<string> = [
  'map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap',
  'aoMap', 'bumpMap', 'lightMap', 'envMap', 'alphaMap', 'displacementMap',
  'clearcoatMap', 'clearcoatNormalMap', 'clearcoatRoughnessMap',
  'iridescenceMap', 'iridescenceThicknessMap',
  'sheenColorMap', 'sheenRoughnessMap',
  'specularColorMap', 'specularIntensityMap',
  'transmissionMap', 'thicknessMap',
  'anisotropyMap',
];

interface TextureAccumEntry {
  texture: THREE.Texture;
  estimatedBytes: number;
  refs: Set<string>;
}

interface TextureSnapshotResult {
  entries: PerformanceSnapshotTextureEntry[];
  /** Total textures meeting the ≥1 MB threshold, before any `maxTextureEntries` cap. */
  total: number;
}

/**
 * Traverses the world scene, collects all unique textures from mesh materials,
 * estimates their GPU memory, and returns entries sorted by size descending.
 */
function collectTextureSnapshot(world: World, maxTextureEntries?: number): TextureSnapshotResult {
  const byUuid = new Map<string, TextureAccumEntry>();

  const addTexture = (texture: THREE.Texture, ref: string): void => {
    let entry = byUuid.get(texture.uuid);
    if (!entry) {
      entry = {
        texture,
        estimatedBytes: estimateTextureBytes(texture),
        refs: new Set(),
      };
      byUuid.set(texture.uuid, entry);
    }
    entry.refs.add(ref);
  };

  world.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) {
      return;
    }

    // Walk parent chain to find the nearest SceneNode → root for attribution
    let rootLabel = '';
    let node: THREE.Object3D | null = obj;
    while (node) {
      if (node instanceof SceneNode) {
        const root = node.getRoot();
        if (root) {
          rootLabel = ClassRegistry.getClassOrConstructorName(root);
        }
        break;
      }
      node = node.parent;
    }

    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat) {
        continue;
      }
      for (const slot of MATERIAL_TEXTURE_SLOTS) {
        const value = (mat as Record<string, unknown>)[slot];
        if (!(value instanceof THREE.Texture)) {
          continue;
        }
        const ref = rootLabel ? `${rootLabel} (${slot})` : slot;
        addTexture(value, ref);
      }
    }
  });

  const aboveThreshold = [...byUuid.values()]
    .filter(e => e.estimatedBytes >= MIN_TEXTURE_BYTES)
    .sort((a, b) => b.estimatedBytes - a.estimatedBytes);

  const entries = limitTextureEntries(aboveThreshold, maxTextureEntries).map((e) => {
    const tex = e.texture;
    const img = tex.image as TextureImageDims | null | undefined;
    const w = img?.width ?? 0;
    const h = img?.height ?? 0;
    const isCube = (tex as THREE.CubeTexture).isCubeTexture;
    const depth = (tex as THREE.DataArrayTexture).isDataArrayTexture
      ? ((tex as THREE.DataArrayTexture).image as TextureImageDims | null | undefined)?.depth
      : (tex as THREE.Data3DTexture).isData3DTexture
        ? ((tex as THREE.Data3DTexture).image as TextureImageDims | null | undefined)?.depth
        : undefined;
    const entry: PerformanceSnapshotTextureEntry = {
      name: (tex.userData.assetPath as string | undefined) ?? (tex.name.length > 0 ? tex.name : tex.uuid),
      width: w,
      height: h,
      format: textureFormatLabel(tex),
      estimatedBytes: e.estimatedBytes,
      mipmaps: tex.generateMipmaps || ((tex as THREE.CompressedTexture).mipmaps?.length ?? 0) > 1,
      faces: isCube ? 6 : 1,
      referencedBy: [...e.refs],
    };
    if (depth !== undefined) {
      entry.depth = depth;
    }
    return entry;
  });

  return { entries, total: aboveThreshold.length };
}

function collectRootsByClass(roots: SceneNode[]): { className: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const root of roots) {
    const className = ClassRegistry.getClassOrConstructorName(root);
    counts.set(className, (counts.get(className) ?? 0) + 1);
  }

  return [...counts.entries()]
    .map(([className, count]) => ({ className, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, TOP_CLASS_COUNT);
}

function componentHasTickOverride(component: SceneNode): boolean {
  const proto = Object.getPrototypeOf(component) as SceneNode;
  return proto.tickPrePhysics !== SceneNode.prototype.tickPrePhysics
    || proto.tickPostPhysics !== SceneNode.prototype.tickPostPhysics;
}

function rootHasTickOverride(root: SceneNode): boolean {
  const proto = Object.getPrototypeOf(root) as SceneNode;
  return proto.tickPrePhysics !== SceneNode.prototype.tickPrePhysics
    || proto.tickPostPhysics !== SceneNode.prototype.tickPostPhysics;
}

function rootHasSimulationComponent(root: SceneNode): boolean {
  for (const component of root.getNodes(SceneNode)) {
    const className = ClassRegistry.getClassOrConstructorName(component);
    if (className.includes('Movement') || className.includes('BehaviorTree')) {
      return true;
    }
    if (componentHasTickOverride(component)) {
      return true;
    }
  }
  return false;
}

function rootHasPhysics(root: SceneNode): boolean {
  const physics = root.getPhysicsEngine();
  if (!physics) {
    return false;
  }
  for (const component of root.getNodes(PrimitiveNode)) {
    if (physics.getNodeState(component) !== null) {
      return true;
    }
  }
  return false;
}

function isIdleTicker(root: SceneNode): boolean {
  if (root instanceof InfoNode) {
    return true;
  }
  if (rootHasTickOverride(root)) {
    return false;
  }
  if (rootHasPhysics(root)) {
    return false;
  }
  if (rootHasSimulationComponent(root)) {
    return false;
  }
  return true;
}

function collectTickAudit(roots: SceneNode[]): PerformanceSnapshotSimulation['tickAudit'] {
  const overrideCounts = new Map<string, number>();

  for (const root of roots) {
    for (const component of root.getNodes(SceneNode)) {
      if (componentHasTickOverride(component)) {
        const className = ClassRegistry.getClassOrConstructorName(component);
        overrideCounts.set(className, (overrideCounts.get(className) ?? 0) + 1);
      }
    }
  }

  return {
    rootsTicking: roots.length,
    componentsWithTickOverride: [...overrideCounts.entries()]
      .map(([className, count]) => ({ className, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, TOP_CLASS_COUNT),
  };
}

const MAX_SCOPES = 100;
/** Matches the bounded aggregate plus legacy per-frame labels. */
const FRAME_LABEL_RE = /^frame(?: \d+)?$/;
/** Matches labels with a numeric suffix like "renderObjects (291)" — captured base used for aggregation. */
const SCOPE_GROUP_RE = /^(.+?) \(\d+\)$/;

function normalizeScopeLabel(label: string): string {
  return SCOPE_GROUP_RE.exec(label)?.[1] ?? label;
}

/**
 * Merges scopes that share a normalized label (e.g. "renderObjects (291)" and
 * "renderObjects (262)") into a single entry. Averages are sample-weighted; min/max
 * take extremes; p95 is approximated by the group max since raw samples are unavailable.
 */
function mergeScopeStats(group: ProfilerScopeStats[]): ProfilerScopeStats {
  if (group.length === 1) {
    return { ...group[0], label: normalizeScopeLabel(group[0].label) };
  }
  const totalSamples = group.reduce((sum, s) => sum + s.samples, 0) || group.length;
  const weightedAvg = (pick: (s: ProfilerScopeStats) => number | undefined): number | undefined => {
    let weighted = 0;
    let weight = 0;
    for (const s of group) {
      const value = pick(s);
      if (value !== undefined) {
        weighted += value * s.samples;
        weight += s.samples;
      }
    }
    return weight > 0 ? weighted / weight : undefined;
  };

  const hasSelf = group.some(s => s.selfAvg !== undefined);
  const hasCpf = group.some(s => s.callsPerFrame !== undefined);

  return {
    label: normalizeScopeLabel(group[0].label),
    samples: totalSamples,
    avg: weightedAvg(s => s.avg) ?? 0,
    min: Math.min(...group.map(s => s.min)),
    max: Math.max(...group.map(s => s.max)),
    p95: Math.max(...group.map(s => s.p95)),
    selfAvg: hasSelf ? weightedAvg(s => s.selfAvg) : undefined,
    selfMin: hasSelf ? Math.min(...group.flatMap(s => s.selfMin !== undefined ? [s.selfMin] : [])) : undefined,
    selfMax: hasSelf ? Math.max(...group.flatMap(s => s.selfMax !== undefined ? [s.selfMax] : [])) : undefined,
    selfP95: hasSelf ? Math.max(...group.flatMap(s => s.selfP95 !== undefined ? [s.selfP95] : [])) : undefined,
    // Sum calls-per-frame across merged scopes (each instance contributes independently).
    callsPerFrame: hasCpf ? group.reduce((sum, s) => sum + (s.callsPerFrame ?? 0), 0) : undefined,
  };
}

function aggregateScopes(functionScopes: ProfilerScopeStats[]): ProfilerScopeStats[] {
  const groups = new Map<string, ProfilerScopeStats[]>();
  for (const scope of functionScopes) {
    const key = normalizeScopeLabel(scope.label);
    const existing = groups.get(key);
    if (existing) {
      existing.push(scope);
    } else {
      groups.set(key, [scope]);
    }
  }

  return [...groups.values()].map(mergeScopeStats);
}

interface ProfilerSplit {
  scopes: ProfilerScopeStats[];
  frameStats: FrameTimingStats | undefined;
}

function splitProfilerStats(exported?: readonly object[]): ProfilerSplit {
  const all = (exported ?? THREE.ProfilerService.exportJSON()) as RawProfilerScopeStats[];

  const frameSamples: number[] = [];
  const rawFunctionScopes: RawProfilerScopeStats[] = [];

  for (const s of all) {
    if (FRAME_LABEL_RE.test(s.label)) {
      // Each "frame N" entry has samples=1; collect the single value as a frame-time sample.
      frameSamples.push(s.avg);
    } else {
      rawFunctionScopes.push(s);
    }
  }

  let frameStats: FrameTimingStats | undefined;
  if (frameSamples.length > 0) {
    const sorted = [...frameSamples].sort((a, b) => a - b);
    const avg = sorted.reduce((a, b) => a + b, 0) / sorted.length;
    const budget = 1000 / 60;
    frameStats = {
      frameCount: sorted.length,
      avgMs: avg,
      minMs: sorted[0],
      maxMs: sorted[sorted.length - 1],
      p95Ms: sorted[Math.floor(sorted.length * 0.95)],
      slowFrames: frameSamples.filter(v => v > budget).length,
    };
  }

  const frameCount = frameStats?.frameCount ?? 0;
  const functionScopes: ProfilerScopeStats[] = rawFunctionScopes.map(s => ({
    ...sanitizeScopeStats(s),
    callsPerFrame: frameCount > 0 && s.totalInvocations !== undefined
      ? s.totalInvocations / frameCount
      : undefined,
  }));

  const scopes = aggregateScopes(functionScopes)
    .sort((a, b) => b.avg - a.avg)
    .slice(0, MAX_SCOPES);

  return { scopes, frameStats };
}

function collectGpuProfilerStats(frameCount: number, exported?: readonly object[]): ProfilerScopeStats[] {
  const all = (exported ?? THREE.ProfilerService.exportGpuJSON()) as RawProfilerScopeStats[];
  return all
    .map(scope => ({
      ...sanitizeScopeStats(scope),
      callsPerFrame: frameCount > 0 && scope.totalInvocations !== undefined
        ? scope.totalInvocations / frameCount
        : undefined,
    }))
    .sort((a, b) => b.avg - a.avg)
    .slice(0, MAX_SCOPES);
}

function estimateFrameTimeMs(scopes: ProfilerScopeStats[], frameStats: FrameTimingStats | undefined): number | undefined {
  if (frameStats) {
    return frameStats.avgMs;
  }
  const gameLoopTick = scopes.find(s => s.label === 'BaseGameLoop.tick');
  if (gameLoopTick) {
    return gameLoopTick.avg;
  }
  const worldTick = scopes.find(s => s.label === 'World.tick');
  if (worldTick) {
    return worldTick.avg;
  }
  return undefined;
}

function collectNetworkSnapshot(world: World): PerformanceNetworkSnapshot | undefined {
  const netStats = world.netWorld.getNetStats();
  const hasActivity = netStats.numReplicatedEntities > 0
    || netStats.bytesSentPerSecond > 0
    || netStats.bytesReceivedPerSecond > 0;

  if (!hasActivity) {
    return undefined;
  }

  return {
    numReplicatedEntities: netStats.numReplicatedEntities,
    numClientsInSession: netStats.numClientsInSession,
    bytesSentPerSecond: netStats.bytesSentPerSecond,
    bytesReceivedPerSecond: netStats.bytesReceivedPerSecond,
    numIncomingRPCs: netStats.numIncomingRPCs,
    numOutgoingRPCs: netStats.numOutgoingRPCs,
    serverRttMs: netStats.serverRttMs,
  };
}

function findScope(scopes: ProfilerScopeStats[], label: string): ProfilerScopeStats | undefined {
  return scopes.find(s => s.label === label || s.label.endsWith(`.${label}`) || s.label.includes(label));
}

function buildIssues(snapshot: Omit<PerformanceSnapshotV1, 'issues'>): PerformanceIssue[] {
  const issues: PerformanceIssue[] = [];

  if (snapshot.render.drawCalls > THRESHOLDS.drawCalls) {
    issues.push({
      id: 'high_draw_calls',
      severity: 'warning',
      category: 'render',
      message: `Draw calls (${snapshot.render.drawCalls}) exceed threshold (${THRESHOLDS.drawCalls})`,
      suggestion: 'Batch meshes via InstancedMesh or merge geometries to reduce draw calls.',
    });
  }

  if (snapshot.render.triangles > THRESHOLDS.triangles) {
    issues.push({
      id: 'high_triangle_count',
      severity: 'warning',
      category: 'render',
      message: `Triangles (${snapshot.render.triangles}) exceed threshold (${THRESHOLDS.triangles})`,
      suggestion: 'Use LOD, culling, or simplify meshes to reduce triangle count.',
    });
  }

  const scopes = snapshot.timing?.scopes ?? [];
  const frameStats = snapshot.timing?.frameStats;

  // Frame timing issue — from aggregated frameStats (preferred) or from function scopes.
  if (frameStats) {
    const budget = 1000 / 60;
    const slowRatio = frameStats.slowFrames / frameStats.frameCount;
    if (frameStats.avgMs > budget || slowRatio > 0.1) {
      const severity = frameStats.avgMs > budget * 2 || slowRatio > 0.3 ? 'critical' : 'warning';
      issues.push({
        id: 'frame_budget_pressure',
        severity,
        category: 'timing',
        message: `Frame time avg ${frameStats.avgMs.toFixed(1)} ms (p95: ${frameStats.p95Ms.toFixed(1)} ms, max: ${frameStats.maxMs.toFixed(1)} ms). ${frameStats.slowFrames}/${frameStats.frameCount} frames exceeded 16.7 ms budget.`,
        suggestion: 'Check exclusive (self) time in the scope table to find where actual work happens. Run perf.snapshot 5 for aggregated function-level data.',
      });
    }
  } else {
    // Fallback: derive from function scopes when no frame-level data is available.
    const budget = 1000 / 60;
    const overBudgetMs = budget * (THRESHOLDS.frameBudgetPercent / 100);
    const criticalMs = budget * 0.8;
    const overBudgetScopes = scopes.filter(s => s.avg > overBudgetMs);
    if (overBudgetScopes.length > 0) {
      const worst = overBudgetScopes.slice(0, 5);
      const hasCritical = worst.some(s => s.avg > criticalMs);
      const worstDesc = worst
        .map(s => {
          const self = s.selfAvg !== undefined ? `, self ${s.selfAvg.toFixed(1)} ms` : '';
          return `${s.label} (avg ${s.avg.toFixed(1)} ms${self})`;
        })
        .join('; ');
      issues.push({
        id: 'frame_budget_pressure',
        severity: hasCritical ? 'critical' : 'warning',
        category: 'timing',
        message: `${overBudgetScopes.length} scope(s) exceed ${overBudgetMs.toFixed(1)} ms avg. Worst: ${worstDesc}`,
        suggestion: 'Check exclusive (self) time to find where actual work happens vs. orchestration.',
      });
    }
  }

  const tickScope = findScope(scopes, 'tickActorsPrePhysics');
  if (tickScope
    && tickScope.avg > THRESHOLDS.tickStormMs
    && snapshot.world.rootCount > THRESHOLDS.tickStormRootCount) {
    issues.push({
      id: 'tick_storm',
      severity: 'warning',
      category: 'simulation',
      message: `Root pre-physics tick (${tickScope.avg.toFixed(2)} ms) is high with ${snapshot.world.rootCount} roots`,
      suggestion: 'Reduce per-root tick work, disable unnecessary tickers, or batch updates.',
    });
  }

  const physicsScope = findScope(scopes, 'world.step');
  const bodyCount = snapshot.simulation?.physics?.bodies ?? 0;
  if (physicsScope && physicsScope.avg > THRESHOLDS.physicsStepMs) {
    issues.push({
      id: 'physics_step_heavy',
      severity: 'warning',
      category: 'physics',
      message: `Physics step (${physicsScope.avg.toFixed(2)} ms) exceeds threshold (${THRESHOLDS.physicsStepMs} ms)`,
      suggestion: 'Reduce dynamic bodies, simplify colliders, or lower physics update rate.',
    });
  }
  if (bodyCount > THRESHOLDS.physicsBodies) {
    issues.push({
      id: 'physics_body_count',
      severity: 'info',
      category: 'physics',
      message: `Physics bodies (${bodyCount}) exceed threshold (${THRESHOLDS.physicsBodies})`,
      suggestion: 'Review static vs dynamic body usage and merge colliders where possible.',
    });
  }

  const collisionEvents = snapshot.simulation?.physics?.collisionEventsLastFrame ?? 0;
  if (collisionEvents > THRESHOLDS.collisionEventsPerFrame) {
    issues.push({
      id: 'collision_event_storm',
      severity: 'warning',
      category: 'physics',
      message: `High collision event count (${collisionEvents}/frame) exceeds threshold (${THRESHOLDS.collisionEventsPerFrame})`,
      suggestion: 'Reduce overlapping colliders, use collision layers/filters, or switch to sensors for non-physical overlap detection.',
    });
  }

  const idleCount = snapshot.simulation?.idleTickerCount ?? 0;
  if (snapshot.world.rootCount > 0 && idleCount / snapshot.world.rootCount > THRESHOLDS.idleTickerRatio) {
    issues.push({
      id: 'idle_tick_waste',
      severity: 'info',
      category: 'simulation',
      message: `${idleCount} of ${snapshot.world.rootCount} roots tick without simulation work (${((idleCount / snapshot.world.rootCount) * 100).toFixed(0)}%)`,
      suggestion: 'Consider InfoNode for state-only objects or skip ticking for passive roots.',
    });
  }

  if (snapshot.network && snapshot.network.bytesSentPerSecond > THRESHOLDS.netBytesPerSecond) {
    issues.push({
      id: 'net_saturation',
      severity: 'warning',
      category: 'network',
      message: `Network send rate (${snapshot.network.bytesSentPerSecond} B/s) is high`,
      suggestion: 'Reduce replication frequency, filter irrelevant objects, or compress RPC payloads.',
    });
  }

  const gpu = snapshot.memory.gpu;
  if (gpu?.totalBytes !== undefined) {
    if (gpu.totalBytes > THRESHOLDS.gpuMemoryCriticalBytes) {
      issues.push({
        id: 'high_gpu_memory_critical',
        severity: 'critical',
        category: 'memory',
        message: `GPU memory (${formatBytes(gpu.totalBytes)}) exceeds critical threshold (${formatBytes(THRESHOLDS.gpuMemoryCriticalBytes)})`,
        suggestion: 'Review texture sizes, dispose unused geometries/materials, and reduce render target count.',
      });
    } else if (gpu.totalBytes > THRESHOLDS.gpuMemoryBytes) {
      issues.push({
        id: 'high_gpu_memory',
        severity: 'warning',
        category: 'memory',
        message: `GPU memory (${formatBytes(gpu.totalBytes)}) exceeds threshold (${formatBytes(THRESHOLDS.gpuMemoryBytes)})`,
        suggestion: 'Review texture sizes, dispose unused geometries/materials, and reduce render target count.',
      });
    }
  }

  if (gpu?.textures?.sizeBytes !== undefined && gpu.textures.sizeBytes > THRESHOLDS.textureMemoryBytes) {
    issues.push({
      id: 'high_texture_memory',
      severity: 'warning',
      category: 'memory',
      message: `Sampled texture GPU memory (${formatBytes(gpu.textures.sizeBytes)}, ${gpu.textures.count} textures) exceeds threshold (${formatBytes(THRESHOLDS.textureMemoryBytes)})`,
      suggestion: 'Use compressed textures, lower resolution, atlasing, or dispose unused textures.',
    });
  }

  if (gpu?.renderTargets?.sizeBytes !== undefined && gpu.renderTargets.sizeBytes > THRESHOLDS.renderTargetMemoryBytes) {
    issues.push({
      id: 'high_render_target_memory',
      severity: 'warning',
      category: 'memory',
      message: `Render target GPU memory (${formatBytes(gpu.renderTargets.sizeBytes)}, ${gpu.renderTargets.count} render targets) exceeds threshold (${formatBytes(THRESHOLDS.renderTargetMemoryBytes)})`,
      suggestion: 'Lower resolution scale, reduce MSAA, pool transient targets, or drop unused post-processing passes.',
    });
  }

  if (gpu?.programs && gpu.programs.count > THRESHOLDS.programCount) {
    issues.push({
      id: 'high_program_count',
      severity: 'info',
      category: 'memory',
      message: `Shader program count (${gpu.programs.count}) exceeds threshold (${THRESHOLDS.programCount})`,
      suggestion: 'Merge materials, reuse shaders, or reduce unique material variants.',
    });
  }

  const worstGpuTexture = snapshot.memory.topGpuTextures?.[0] ?? snapshot.memory.topTextures?.[0];
  if (worstGpuTexture && worstGpuTexture.estimatedBytes > THRESHOLDS.singleTextureLargeBytes) {
    const worstKind = 'kind' in worstGpuTexture ? worstGpuTexture.kind : 'sampled';
    const kindLabel = worstKind !== 'sampled' ? ` [${worstKind}]` : '';
    issues.push({
      id: 'oversized_texture',
      severity: 'warning',
      category: 'memory',
      message: `Largest GPU texture "${worstGpuTexture.name}"${kindLabel} estimated at ${formatBytes(worstGpuTexture.estimatedBytes)} (${worstGpuTexture.width}×${worstGpuTexture.height} ${worstGpuTexture.format})`,
      suggestion: worstKind === 'renderTarget' || worstKind === 'depth'
        ? 'Reduce internal resolution, MSAA sample count, or HDR buffer precision.'
        : 'Reduce resolution, apply block compression (BC7/ASTC), or split into texture atlases.',
    });
  }

  if (!snapshot.timing?.profiler.enabled) {
    issues.push({
      id: 'profiler_disabled',
      severity: 'info',
      category: 'timing',
      message: 'CPU profiler was not enabled — timing scopes are omitted',
      suggestion: 'Turn on Insights in the Profiler panel, or call profiler.enable, before capturing timing data.',
    });
  }

  return issues;
}

/**
 * Collects a compact performance snapshot from the active world.
 */
export function collectPerformanceSnapshot(
  world: World,
  options: PerformanceSnapshotOptions = {},
): PerformanceSnapshotV1 {
  const roots = world.getRootNodes();
  const renderer = world.getRenderer();

  const render: PerformanceSnapshotRender = renderer
    ? readRenderStats(renderer)
    : {
      drawCalls: 0,
      triangles: 0,
      points: 0,
      lines: 0,
      geometries: 0,
      textures: 0,
    };

  const memory: PerformanceSnapshotMemory = {};
  const perfMemory = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
  if (perfMemory) {
    memory.jsHeapUsedMB = Math.round((perfMemory.usedJSHeapSize / (1024 * 1024)) * 100) / 100;
  }
  if (renderer) {
    memory.gpu = readGpuMemoryStats(renderer);
    const textureSnapshot = collectTextureSnapshot(world, options.maxTextureEntries);
    memory.topTextures = textureSnapshot.entries;
    memory.topTexturesTotal = textureSnapshot.total;
    const webgpu = renderer.asWebGPU();
    if (webgpu) {
      const liveGpuTextures = collectLiveGpuTextureSnapshot(webgpu, options.maxTextureEntries);
      if (liveGpuTextures) {
        memory.topGpuTextures = liveGpuTextures.entries;
        memory.topGpuTexturesTotal = liveGpuTextures.total;
      }
    }
  }

  const insightsCapture = options.insightsCapture;
  const profilerEnabled = insightsCapture !== undefined || THREE.ProfilerService.isEnabled();
  let timing: PerformanceSnapshotTiming | undefined;
  if (profilerEnabled) {
    const { scopes, frameStats } = splitProfilerStats(insightsCapture?.cpu);
    const gpuScopes = collectGpuProfilerStats(frameStats?.frameCount ?? 0, insightsCapture?.gpu);
    const frameTimeMs = estimateFrameTimeMs(scopes, frameStats);
    const profile = insightsCapture?.profile ?? THREE.ProfilerService.getProfile();
    timing = {
      profiler: {
        enabled: true,
        profile: profile === 'full' ? 'full' : 'stats',
        sampleWindow: insightsCapture?.sampleWindow
          ?? options.sampleWindow
          ?? PROFILER_SAMPLE_WINDOW,
      },
      frameStats,
      scopes,
      gpuScopes,
      frameTimeMs,
    };
  }

  const physicsEngine = world.gameLoop?.physicsEngine;
  const simulation: PerformanceSnapshotSimulation = {
    physics: physicsEngine?.getPerformanceStats(),
    timers: { activeTimers: world.timerSystem.getActiveTimerCount() },
    tweens: { activeTweens: world.tweenManager.getActiveTweenCount() },
    tickAudit: collectTickAudit(roots),
    idleTickerCount: roots.filter(isIdleTicker).length,
  };

  const partial: Omit<PerformanceSnapshotV1, 'issues'> = {
    schemaVersion: SCHEMA_VERSION,
    capturedAt: new Date().toISOString(),
    meta: {
      gameId: options.gameId,
      mapName: options.mapName,
      renderer: renderer?.asWebGL() ? 'webgl' : renderer?.asWebGPU() ? 'webgpu' : 'unknown',
      playState: world.getPlayState(),
      fps: options.fps ?? (timing?.frameTimeMs ? Math.round(1000 / timing.frameTimeMs) : undefined),
    },
    render,
    world: {
      rootCount: roots.length,
      rootsByClass: collectRootsByClass(roots),
    },
    memory,
    timing,
    simulation,
    network: collectNetworkSnapshot(world),
  };

  return {
    ...partial,
    issues: buildIssues(partial),
  };
}

/**
 * Formats a short text summary for console output.
 */
export function formatPerformanceSnapshotSummary(snapshot: PerformanceSnapshotV1): string {
  const lines: string[] = [
    `[PerformanceSnapshot] captured ${snapshot.capturedAt}`,
    `  renderer: ${snapshot.meta.renderer} | play: ${snapshot.meta.playState}${snapshot.meta.fps ? ` | fps: ~${snapshot.meta.fps}` : ''}`,
    `  render: ${snapshot.render.drawCalls} draws, ${snapshot.render.triangles} tris, ${snapshot.render.geometries} geo, ${snapshot.render.textures} tex`,
    `  world: ${snapshot.world.rootCount} roots`,
  ];

  if (snapshot.memory.gpu) {
    const gpu = snapshot.memory.gpu;
    const parts: string[] = [];
    if (gpu.totalBytes !== undefined) {
      parts.push(`${formatBytes(gpu.totalBytes)} total`);
    }
    if (gpu.textures.sizeBytes !== undefined) {
      parts.push(`sampled ${formatBytes(gpu.textures.sizeBytes)} (${gpu.textures.count})`);
    } else if (gpu.textures.count > 0) {
      parts.push(`${gpu.textures.count} sampled`);
    }
    if (gpu.renderTargets?.sizeBytes !== undefined) {
      parts.push(`RT ${formatBytes(gpu.renderTargets.sizeBytes)} (${gpu.renderTargets.count})`);
    }
    if (gpu.depthTextures?.sizeBytes !== undefined) {
      parts.push(`depth ${formatBytes(gpu.depthTextures.sizeBytes)} (${gpu.depthTextures.count})`);
    }
    if (gpu.attributes?.sizeBytes !== undefined) {
      parts.push(`attrs ${formatBytes(gpu.attributes.sizeBytes)} (${gpu.attributes.count})`);
    }
    if (parts.length > 0) {
      lines.push(`  gpu memory: ${parts.join(' | ')}`);
    }
  }
  if (snapshot.memory.jsHeapUsedMB !== undefined) {
    lines.push(`  js heap: ${snapshot.memory.jsHeapUsedMB} MB`);
  }
  const gpuTextureEntries = snapshot.memory.topGpuTextures ?? [];
  const gpuTextureTotal = snapshot.memory.topGpuTexturesTotal ?? gpuTextureEntries.length;
  if (gpuTextureTotal > 0 || gpuTextureEntries.length > 0) {
    const listedBytes = sumEstimatedTextureBytes(gpuTextureEntries);
    const shown = gpuTextureEntries.length;
    const listPart = shown < gpuTextureTotal
      ? `, ${formatBytes(listedBytes)} in listed ${shown}`
      : `, ${formatBytes(listedBytes)} total`;
    lines.push(`  gpu textures: ${gpuTextureTotal} ≥1 MB${listPart}`);
    for (const tex of gpuTextureEntries) {
      const dim = formatTextureDimensions(tex.width, tex.height, tex.faces, tex.depth);
      const kindPart = tex.kind !== 'sampled' ? `[${tex.kind}] ` : '';
      lines.push(
        `    ${formatBytes(tex.estimatedBytes).padStart(9)}  ${kindPart}${tex.name} (${dim} ${tex.format}${tex.mipmaps ? '' : ', no mips'})`,
      );
    }
  }
  const materialTextureEntries = snapshot.memory.topTextures ?? [];
  const materialTextureTotal = snapshot.memory.topTexturesTotal ?? materialTextureEntries.length;
  if (materialTextureTotal > 0 || materialTextureEntries.length > 0) {
    const listedBytes = sumEstimatedTextureBytes(materialTextureEntries);
    const shown = materialTextureEntries.length;
    const listPart = shown < materialTextureTotal
      ? `, ${formatBytes(listedBytes)} in listed ${shown}`
      : `, ${formatBytes(listedBytes)} total`;
    lines.push(`  material textures: ${materialTextureTotal} ≥1 MB${listPart}`);
    for (const tex of materialTextureEntries) {
      const dim = formatTextureDimensions(tex.width, tex.height, tex.faces, tex.depth);
      const refs = tex.referencedBy.length > 0 ? `  <- ${tex.referencedBy.slice(0, 3).join(', ')}` : '';
      const moreRefs = tex.referencedBy.length > 3 ? ` +${tex.referencedBy.length - 3}` : '';
      lines.push(
        `    ${formatBytes(tex.estimatedBytes).padStart(9)}  ${tex.name} (${dim} ${tex.format}${tex.mipmaps ? '' : ', no mips'})${refs}${moreRefs}`,
      );
    }
  }

  if (snapshot.simulation?.physics) {
    const p = snapshot.simulation.physics;
    const collisionPart = p.collisionEventsLastFrame !== undefined
      ? `, ${p.collisionEventsLastFrame} collision events/frame`
      : '';
    lines.push(`  physics: ${p.bodies} bodies, ${p.colliders} colliders, ${p.vehicles} vehicles${collisionPart}`);
  }
  if (snapshot.simulation?.idleTickerCount !== undefined) {
    lines.push(`  simulation: ${snapshot.simulation.idleTickerCount} idle tickers, ${snapshot.simulation.timers?.activeTimers ?? 0} timers, ${snapshot.simulation.tweens?.activeTweens ?? 0} tweens`);
  }

  if (snapshot.timing?.frameStats) {
    const fs = snapshot.timing.frameStats;
    lines.push(`  frame timing (${fs.frameCount} samples): avg ${fs.avgMs.toFixed(1)} ms | p95 ${fs.p95Ms.toFixed(1)} ms | max ${fs.maxMs.toFixed(1)} ms | slow frames: ${fs.slowFrames}/${fs.frameCount}`);
  }

  if (snapshot.timing?.scopes.length) {
    const hasSelf = snapshot.timing.scopes.some(s => s.selfAvg !== undefined);
    const hasCpf = snapshot.timing.scopes.some(s => s.callsPerFrame !== undefined);
    const header = hasSelf
      ? '  top function scopes — incl avg | incl p95 | excl avg | excl p95 (ms):'
      : '  top function scopes (avg ms):';
    lines.push(header);
    for (const scope of snapshot.timing.scopes.slice(0, 10)) {
      const cpfPart = hasCpf
        ? `  ×${(scope.callsPerFrame ?? 0).toFixed(1)}/fr`
        : '';
      if (hasSelf && scope.selfAvg !== undefined) {
        lines.push(
          `    ${scope.label.padEnd(48)} incl: ${scope.avg.toFixed(2).padStart(7)} / p95 ${scope.p95.toFixed(2).padStart(7)}  excl: ${scope.selfAvg.toFixed(2).padStart(7)} / p95 ${scope.selfP95!.toFixed(2).padStart(7)}${cpfPart}`,
        );
      } else {
        lines.push(`    ${scope.label.padEnd(48)} avg: ${scope.avg.toFixed(2).padStart(7)} ms  p95: ${scope.p95.toFixed(2).padStart(7)} ms${cpfPart}`);
      }
    }
  } else if (snapshot.timing?.profiler.enabled) {
    lines.push('  no function scopes recorded — ensure profiler is enabled BEFORE game starts, or run: profiler.enable');
  }

  if (snapshot.timing?.gpuScopes?.length) {
    lines.push('  top GPU scopes (avg | p95 ms):');
    for (const scope of snapshot.timing.gpuScopes.slice(0, 10)) {
      lines.push(
        `    ${scope.label.padEnd(48)} ${scope.avg.toFixed(2).padStart(7)} / ${scope.p95.toFixed(2).padStart(7)}`,
      );
    }
  }

  if (snapshot.issues.length) {
    lines.push(`  issues (${snapshot.issues.length}):`);
    for (const issue of snapshot.issues.slice(0, 8)) {
      lines.push(`    [${issue.severity}] ${issue.message}`);
    }
  }

  return lines.join('\n');
}

function buildSnapshotFilename(): string {
  const now = new Date();
  const p = (n: number) => `${n}`.padStart(2, '0');
  const stamp = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}_${p(now.getHours())}-${p(now.getMinutes())}-${p(now.getSeconds())}`;
  return `gnsx-perf-${stamp}.json`;
}

/**
 * Downloads a performance snapshot as JSON in the browser.
 */
export function downloadPerformanceSnapshot(snapshot: PerformanceSnapshotV1, filename?: string): void {
  if (!isBrowser()) {
    logger.log('[PerformanceSnapshot] downloadPerformanceSnapshot() only works in the browser.');
    logger.log(JSON.stringify(snapshot, null, 2));
    return;
  }

  const json = JSON.stringify(snapshot, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename ?? buildSnapshotFilename();
  a.click();
  URL.revokeObjectURL(url);
  logger.log(`[PerformanceSnapshot] Downloaded: ${a.download} (${json.length} bytes, ${snapshot.issues.length} issues)`);
}
