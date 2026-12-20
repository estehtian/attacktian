/**
 * Runtime plugin loader owned by `World` (its `pluginManager` field): compiles plugin source, instantiates the default
 * export and keeps one `IPlugin` per name, with in-memory state hand-over on reload.
 *
 * @gotcha Plugin code runs in the host realm: the sandbox preamble only shadows some globals and is no isolate.
 * @gotcha Nothing unloads plugins when the `World` is destroyed: their dispose never runs unless you call
 * `unloadPlugin`.
 *
 * @remarks
 * `loadPlugin` calls `UserCodeEngine` initialization, which fetches esbuild-wasm from a CDN on first use. Worlds that
 * never load a plugin never start it.
 *
 * @module
 */

import { ObjectTracker } from '../systems/ObjectTracker.js';
import { logger } from '../utils/Logger.js';
import { UserCodeEngine } from '../utils/UserCodeEngine.js';

import type { IPlugin } from './Plugin.js';
import type { World } from '../game/World.js';

/**
 * Runtime plugin loader owned by `World` (its `pluginManager` field): compiles plugin source, instantiates the default
 * export and keeps one `IPlugin` per name, with in-memory state hand-over on reload.
 *
 * @public @derived reachable
 */
export class PluginManager {
  private userCodeEngine: UserCodeEngine = new UserCodeEngine();
  private world: WeakRef<World>;
  private plugins: Record<string, IPlugin> = {};
  private pluginStates: Record<string, any> = {};

  /**
   * Creates a new PluginManager instance.
   *
   * @param world - WeakRef to the game world to prevent circular references
   */
  constructor(world: WeakRef<World>) {
    ObjectTracker.track(this);
    this.world = world;
    // Do not start esbuild-wasm here. initialize() is awaited in loadPlugin() so
    // headless World construction (tests, template-scene generation) does not
    // leave a WASM CLI child that EPIPE-crashes on process exit.
  }

  /**
   * Load and initialize a plugin from TypeScript/JavaScript source code.
   *
   * @gotcha Unloads any same-named plugin first, without awaiting its dispose, and leaves it unloaded if the new
   * one fails.
   * @gotcha Compile errors, a missing default export or a failed init resolve null; a throwing module or a
   * non-browser environment rejects.
   *
   * @param name - Unique identifier for the plugin
   * @param code - TypeScript/JavaScript source whose default export is a class implementing `IPlugin`
   * @param loadPreviousState - Whether to pass the state saved from the previous same-named instance to `init`
   * @returns The loaded plugin instance, or null if compilation, instantiation or `init` failed
   */
  public async loadPlugin(name: string, code: string, loadPreviousState: boolean): Promise<IPlugin | null> {
    this.unloadPlugin(name);

    await this.userCodeEngine.initialize();
    const result = await this.userCodeEngine.compile(this.wrapInSandbox(code));
    if (result.errors.length > 0) {
      logger.error('Compilation errors:', result.errors);
      return null;
    }

    const module = await this.userCodeEngine.import(result);
    const pluginClass = module.default;
    if (!pluginClass) {
      logger.error('Plugin class not found');
      return null;
    }

    try {
      const plugin = new pluginClass();
      if (await plugin.init(this.world.deref(), loadPreviousState ? this.pluginStates[name] : undefined)) {
        this.plugins[name] = plugin;
        return plugin;
      } else {
        logger.error(`Failed to initialize ${name} plugin.`);
        return null;
      }
    } catch (error) {
      logger.error('Error initializing plugin:', error);
      return null;
    }
  }

  /**
   * Unload a plugin, saving its state and cleaning up resources.
   *
   * @gotcha Dispose is not awaited.
   *
   * @param name - Name of the plugin to unload; a name that is not loaded is ignored
   */
  public async unloadPlugin(name: string): Promise<void> {
    const plugin = this.plugins[name];
    if (!plugin) {
      return;
    }
    this.pluginStates[name] = plugin.saveState();
    plugin.dispose();
    delete this.plugins[name];
  }

  private wrapInSandbox(code: string): string {
    return `
            "use strict";

            // Disable dangerous globals
            const window = undefined;
            const document = undefined;
            // const eval = undefined;
            const Function = undefined;
            const require = undefined;
            const process = undefined;
            const global = undefined;
            const globalThis = undefined;

            ${code}
        `;
  }
}
