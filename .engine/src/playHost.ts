/**
 * Entry point for the play host contract, published as `@gnsx/genesys.js/play-host`.
 *
 * The editor reaches the engine that runs a published game only through a `PlayHostEngine`: this engine's
 * `playHost`, or an editor adapter for an older major. It imports the contract's types from here, never from the
 * root entry, so its play code cannot name a type of an engine other than the one running the game.
 *
 * The engine API compatibility check covers the root entry within a major. This subpath has its own API report
 * (`api/play-host.api.md`), which may only grow across majors; `src/host/PlayHostEngine.ts` states the rules.
 *
 * @module
 */

// Importing the contract loads the whole engine, as the root entry does: modules register classes when they load.
import './internal.js';

export { playHost } from './host/playHost.js';

export type {
  PlayHostAccount,
  PlayHostAssetPath,
  PlayHostAssetPathEncodeState,
  PlayHostAssetPathEncodeStates,
  PlayHostAssetPathStatics,
  PlayHostAvatars,
  PlayHostBakedAssets,
  PlayHostBootstrapLayout,
  PlayHostCapture,
  PlayHostEngine,
  PlayHostEngineProvided,
  PlayHostGameRuntime,
  PlayHostMatchmaking,
  PlayHostMatchmakingError,
  PlayHostNet,
  PlayHostPlayShell,
  PlayHostProjectContextOptions,
  PlayHostRuntimeOptions,
  PlayHostStorage,
  PlayHostStorageProvider,
} from './host/PlayHostEngine.js';
export type { LagSimulationConfig, NetSettings } from './host/runtimeContract.js';

// Shapes the editor builds and hands to the game, or receives from it, and every type they name: a shape that is not
// exported here is missing from api/play-host.api.md, so a change to it would cross majors unseen.
export type { AnimationClipSource, ExternalAnimationSource } from './animation/AnimationTypes.js';
export type { AvatarBodyPart, AvatarSocketName } from './avatar/AvatarBodyPart.js';
export type {
  AvatarDescription,
  AvatarItemRef,
  AvatarScale,
  AvatarSocketDef,
  AvatarSurfaceAssignment,
  CreateAvatarDescriptionOptions,
} from './avatar/AvatarDescription.js';
export type { IAvatarService } from './avatar/IAvatarService.js';
export type {
  AvatarPackClipRef,
  AvatarPackClipValue,
  AvatarPackDependency,
  AvatarPackItemAttach,
  AvatarPackItemCategory,
  AvatarPackItemEntry,
  AvatarPackItemRef,
  AvatarPackItemValue,
  AvatarPackLocalClip,
  AvatarPackSkinRef,
  AvatarPackSurfaceValue,
} from './avatar/pack/AvatarPackArchive.js';
export type { AvatarLookRecipe, AvatarLookRecipeSlot } from './avatar/pack/AvatarLookRecipe.js';
export type { ResolveLookRecipeContext } from './avatar/pack/resolveLookRecipe.js';
// The types PlayHostRuntimeOptions names. `GPU_DETAIL_LABELS` is exported for its type only: PlayProfilerGpuDetail is
// its keys, so without it the report would hide them.
export type { ProfileOnStartOptions, TraceStopLimits } from './game/dev/chromeTraceSession.js';
export type { DebugUIMode } from './game/dev/GameLoopDebugUI.js';
export type { InsightsSettings, TraceFileHandle } from './game/dev/GameLoopProfiler.js';
export type {
  GPU_DETAIL_LABELS,
  PlayProfilerGpuDetail,
  PlayProfilerHudHost,
  PlayProfilerHudOptions,
  PlayProfilerTraceSettings,
} from './game/dev/ProfilerPlayHud.js';
export type { ServerCertificateHashJson } from './multiplayer/connectionOptions.js';
export type { TraceByteSource, TraceReadResult } from './game/dev/traceViewer/traceTypes.js';
export type { QualityTier, ResolvedQualityTier } from './utils/quality/QualityTier.js';
export type { QualityWatchdogOptions } from './utils/quality/QualityWatchdog.js';
export type {
  CreatePartyOptions,
  IMatchmakingClient,
  MatchmakingConfig,
  MatchmakingConnectionInfo,
  MatchmakingHealth,
  MatchmakingLobbySeat,
  MatchmakingMatch,
  MatchmakingMatchKey,
  MatchmakingParty,
  MatchmakingPartyPlayer,
  MatchmakingPartyStatus,
  MatchmakingQueue,
  MatchmakingQueueId,
  MatchmakingQueueInfo,
  MatchmakingTicket,
  MatchmakingTicketPlayer,
  MatchmakingTicketStatus,
} from './multiplayer/matchmaking/types.js';
export type {
  GenesysPlayerAccount,
  GenesysPlayerAccountPeek,
  GenesysPlayShell,
  GenesysPlayShellScreenOrientation,
  GenesysPlayShellVisibilityOptions,
} from './play/genesys-play-shell.js';
// Not `AssetPath` or `IStorageProvider`: the contract names their structural play host versions, and exporting the
// engine's own would let editor play code type against the editor's engine.
export type { FileItem, FileListResult, FileUploadOptions } from './storage/storageProvider.js';
export type { FrameCaptureMimeType, FrameCaptureOptions, FrameCaptureResult, FrameLumaStats } from './systems/FrameCapture.js';
