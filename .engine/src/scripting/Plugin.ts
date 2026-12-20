/**
 * Contract for a runtime plugin: the default-exported class of the source that `PluginManager` compiles and loads.
 *
 * @gotcha The class is built with `new` and no arguments, so do all setup in `init`, not the constructor.
 *
 * @remarks
 * `PluginManager` calls `saveState()` when it unloads or replaces a plugin and keeps the result in memory only.
 * It passes that state to the next instance's `init` when `loadPlugin` is called with `loadPreviousState` true.
 *
 * @module
 */

import type { World } from '../game/World.js';

/** @public @derived reachable */
export interface IPlugin {
  /**
     * Initialize the plugin with access to the game world.
     *
     * @gotcha Returning false makes `PluginManager` drop the instance without calling `dispose` or `saveState`.
     *
     * @param world - The main game world instance
     * @param previousState - State from the previous instance, only when `loadPlugin` asked to restore it
     * @returns true if initialization succeeded, false otherwise
     */
  init(world: World, previousState?: any): Promise<boolean>;

  /**
     * Clean up plugin resources when unloading.
     * Called by `PluginManager.unloadPlugin`, including when `loadPlugin` replaces the plugin.
     *
     * @gotcha `PluginManager` does not await this promise, so release resources synchronously.
     */
  dispose(): Promise<void>;

  /**
     * Save plugin state for persistence across reloads.
     * Called just before `dispose` when the plugin is unloaded or replaced.
     *
     * @returns State that `PluginManager` passes to `init` on a reload that restores state
     */
  saveState(): any;
}
