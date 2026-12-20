/**
 * Game entry point.
 *
 * Each mode is its own GameMode on a shared base (src/game/fps-game-mode-base.ts):
 * - FpsObjectiveGameMode — single player: defeat the enemies, reach the exit.
 *   Scene: assets/default.genesys-scene (the default game scene).
 * - FpsDeathmatchGameMode — online free-for-all deathmatch.
 *   Scene: assets/online-arena.genesys-scene (the default server scene).
 *
 * A scene picks its GameMode in its world settings; scenes that name none use
 * the default passed to the game loop below.
 */

import * as ENGINE from '@gnsx/genesys.js';

import { FpsObjectiveGameMode } from './mission/fps-objective-game-mode.js';

ENGINE.ClassRegistry.addClassesToRedirect({
  // The single game mode became the objective mode when modes were split.
  'GAME.FPSGameMode': 'GAME.FpsObjectiveGameMode',
});

export { ObjectiveState } from './mission/objective-tracker.js';
export { FpsGameModeBase } from './game/fps-game-mode-base.js';
export { FpsObjectiveGameMode } from './mission/fps-objective-game-mode.js';
export { FpsDeathmatchGameMode } from './deathmatch/fps-deathmatch-game-mode.js';

class MyGame extends ENGINE.BaseGameLoop {}

export function main(
  container: HTMLElement,
  options?: Partial<ENGINE.BaseGameLoopOptions>
): ENGINE.IGameLoop {
  const game = new MyGame(container, {
    ...options,
    defaultGameModeClass: FpsObjectiveGameMode,
  });
  return game;
}
