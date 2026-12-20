/**
 * Fallback `IStorageProvider` that `projectContext` uses when no provider was set: downloads with fetch and resolves
 * only @engine and plain URL paths.
 *
 * @gotcha Resolving or downloading an @project path throws: set a custom provider through a project context first.
 * @gotcha `exists` swallows every error, including the @project resolve error, and returns false.
 * @gotcha `uploadFile`, `listFiles` and `buildCurrentProject` always throw.
 * @see DemoStorageProvider - resolves @project paths against a demo folder.
 * @see LocalStorageProvider - Node file-system provider for built projects, with baked-asset remapping.
 *
 * @remarks
 * Downloads append a genesysReload query when the path was invalidated (see `withAssetReloadQuery`). Requests for
 * `.css` files get a `direct` query and a `text/css` Accept header so Vite returns raw CSS, not a JS module.
 *
 * @module
 */

import { ENGINE_PATH_PREFIX, PROJECT_PATH_PREFIX } from '../const.js';

import { withAssetReloadQuery } from './assetReloadQuery.js';
import { AssetPath, AssetPathEncodeState } from './storageProvider.js';

import type { FileListResult, FileUploadOptions, IStorageProvider } from './storageProvider.js';


/**
 * Fallback `IStorageProvider` that `projectContext` uses when no provider was set: downloads with fetch and resolves
 * only @engine and plain URL paths.
 *
 * @internal @derived
 */
export class DefaultStorageProvider implements IStorageProvider {
  public async resolvePath(path: AssetPath, expiry?: number): Promise<AssetPath> {
    if (path.isResolved()) {
      return path;
    }

    if (path.asStringPath.startsWith(PROJECT_PATH_PREFIX)) {
      AssetPath.validatePrefix(path.asStringPath, PROJECT_PATH_PREFIX);
      throw new Error(
        `Cannot use resolvePath with ${PROJECT_PATH_PREFIX} using the default storage provider, ` +
        'you must provide your own storage provider that can resolve them.' +
        'Custom storage providers can be provided via one of the `projectContext` functions.'
      );
    }

    if (path.asStringPath.startsWith(ENGINE_PATH_PREFIX)) {
      path.resolvePath(AssetPath.stripPrefix(path.asStringPath, ENGINE_PATH_PREFIX), AssetPathEncodeState.Unknown);
    } else {
      path.resolvePath(path.asStringPath, AssetPathEncodeState.Unknown);
    }

    return path;
  }

  public async downloadFileAsBuffer(path: AssetPath): Promise<ArrayBuffer> {
    path = await this.resolvePath(path);
    const response = await this.fetchAsset(withAssetReloadQuery(path.getResolvedPath(), path.initialPath));
    this.checkResponse(path, response);
    return response.arrayBuffer();
  }

  public async downloadFileAsJson<T>(path: AssetPath): Promise<T> {
    path = await this.resolvePath(path);
    const response = await this.fetchAsset(withAssetReloadQuery(path.getResolvedPath(), path.initialPath));
    this.checkResponse(path, response);
    return response.json();
  }

  public async downloadFileAsText(path: AssetPath): Promise<string> {
    path = await this.resolvePath(path);
    const response = await this.fetchAsset(withAssetReloadQuery(path.getResolvedPath(), path.initialPath));
    this.checkResponse(path, response);
    return response.text();
  }

  public async uploadFile(path: AssetPath, content: Blob | File | string | ArrayBuffer, options?: FileUploadOptions): Promise<{ path: string; name: string; }> {
    throw new Error(
      'DefaultStorageProvider does not support uploading files. ' +
      'You must provide your own storage provider that can handle uploads.'
    );
  }

  public async listFiles(path: AssetPath, recursive?: boolean, includeHiddenFiles?: boolean): Promise<FileListResult> {
    throw new Error(
      'DefaultStorageProvider does not support listing files. ' +
      'You must provide your own storage provider that can handle listing files.'
    );
  }

  public async exists(path: AssetPath): Promise<boolean> {
    try {
      path = await this.resolvePath(path);
      const response = await this.fetchAsset(path.getResolvedPath(), { method: 'HEAD' });
      return response.ok;
    } catch {
      return false;
    }
  }

  public async buildCurrentProject(): Promise<boolean> {
    throw new Error(
      'DefaultStorageProvider does not support building projects. ' +
      'You must provide your own storage provider that can handle building projects.'
    );
  }

  /**
   * Vite transforms `.css` into a JS module unless the request is marked direct.
   * UI widgets inject the response into a `<style>` tag, so we must receive raw CSS.
   * The `direct` query goes before any `#` fragment, which the browser never sends.
   */
  private fetchAsset(url: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    let fetchUrl = url;

    const hashAt = url.indexOf('#');
    const pathWithoutHash = hashAt === -1 ? url : url.slice(0, hashAt);
    if (/\.css(?:$|\?)/i.test(pathWithoutHash)) {
      if (!/[?&]direct\b/.test(pathWithoutHash)) {
        const fragment = hashAt === -1 ? '' : url.slice(hashAt);
        fetchUrl = `${pathWithoutHash}${pathWithoutHash.includes('?') ? '&direct' : '?direct'}${fragment}`;
      }
      if (!headers.has('Accept')) {
        headers.set('Accept', 'text/css');
      }
    }

    return fetch(fetchUrl, { ...init, headers });
  }

  protected checkResponse(path: AssetPath, response: Response) {
    if (response.ok) {
      return;
    }

    throw new Error(JSON.stringify({
      message: 'Failed to fetch',
      path,
      status: response.status,
      statusText: response.statusText
    }));
  }
}
