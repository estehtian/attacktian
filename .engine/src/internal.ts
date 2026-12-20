/**
 * Full engine barrel: every export, including what the curated root entry (`./index.ts`) leaves out. The package does
 * not export it. The engine's own tests, demos and scripts import it as `@gnsx/genesys.js/internal`, a path alias in
 * `tsconfig.json` and `vite.config.ts`; everything else imports from the root.
 *
 * @module
 */

export * from './gameplay-sim/internal.js';
export * from './entities/internal.js';
export * from './nodes/internal.js';
export * from './game/internal.js';
export * from './navigation/internal.js';
export * from './physics/internal.js';
export * from './render/internal.js';
export * from './systems/internal.js';
// Not in systems/index: it imports PerformanceSnapshot, which imports nodes that import systems/index.
export * from './systems/renderStatsSummary.js';
export * from './ui/internal.js';
export * from './utils/internal.js';
export * from './csg/internal.js';
export * from './animation/internal.js';
export * from './materials.js';
export * from './runtime/internal.js';
export * from './const.js';
export * from './assetClassification.js';
export * from './assetPathHelpers.js';
export * from './play/internal.js';
export * from './storage/internal.js';
/** @public */
export * as WorldCommands from './world-commands/internal.js';
export * from './utils/EditorClassMeta.js';
export * from './multiplayer/internal.js';
export * from './chat/internal.js';
export * from './npc/behavior-tree/internal.js';
export * from './xr/internal.js';
export * from './scripting/internal.js';
export * from './vfx/internal.js';
export * from './lightmapper/internal.js';
export * from './avatar/internal.js';
export * from './host/internal.js';
export * from './interfaces.js';

// Generated
export * from './engine-data.js';

// Stuff below are blacklisted since they're for internal use only
/** @internal @derived */
export const EngineClass = undefined;

// Registered classes that no barrel above exports. Appended by scripts/public-api/curate.ts.
export * from './nodes/visual/MeshSocket.js';
