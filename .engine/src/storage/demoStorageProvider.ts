/**
 * Storage provider that the engine demo launcher creates per demo: it resolves @project paths against a demo folder
 * under the site root, with no project file needed.
 *
 * @see DefaultStorageProvider - base class; throws for @project paths.
 *
 * @module
 */

import { ENGINE_PATH_PREFIX, PROJECT_PATH_PREFIX } from '../const.js';
import { logger } from '../utils/Logger.js';

import { DefaultStorageProvider } from './defaultStorageProvider.js';
import { AssetPath, AssetPathEncodeState } from './storageProvider.js';


export class DemoStorageProvider extends DefaultStorageProvider {
  private readonly demoFolder: string;

  /**
   * @param demoFolder - The folder path for this demo's assets (e.g., 'demos/examples/my-demo')
   */
  constructor(demoFolder?: string) {
    super();
    this.demoFolder = demoFolder ?? '';
  }

  // eslint-disable-next-line custom/require-super-call -- resolves @project paths to the demo folder; the base storage provider throws for them
  public override async resolvePath(path: AssetPath): Promise<AssetPath> {
    if (path.isResolved()) {
      return path;
    }

    const stringPath = path.asStringPath;

    if (stringPath.startsWith(PROJECT_PATH_PREFIX)) {
      // Strip @project/ prefix and resolve relative to demo folder
      const relativePath = AssetPath.stripPrefix(stringPath, PROJECT_PATH_PREFIX);
      const fullPath = this.demoFolder
        ? `/${this.demoFolder}/${relativePath}`
        : `/${relativePath}`;
      path.resolvePath(fullPath, AssetPathEncodeState.Unknown);
      return path;
    }

    if (stringPath.startsWith(ENGINE_PATH_PREFIX)) {
      const enginePath = AssetPath.stripPrefix(stringPath, ENGINE_PATH_PREFIX);
      path.resolvePath(enginePath, AssetPathEncodeState.Unknown);
    } else {
      logger.log(`[DemoStorageProvider] Resolving regular path: ${stringPath}`);
      path.resolvePath(stringPath, AssetPathEncodeState.Unknown);
    }

    return path;
  }
}

