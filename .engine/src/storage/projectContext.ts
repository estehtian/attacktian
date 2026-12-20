/**
 * Process-wide holder (`projectInfo`) of the current project and storage provider, with helpers that set it for a
 * scope. Asset loading resolves @project paths through it.
 *
 * @gotcha Only one context can be active: entering a second one throws, and `projectContext` returns a cleanup
 * function that must be called or the context stays set.
 * @gotcha With no context set, `projectInfo` falls back to `DefaultStorageProvider`, which cannot resolve @project
 * paths.
 * @see usingProjectContextAsync - async variant of `usingProjectContext`.
 *
 * @module
 */

import { logger } from '../utils/Logger.js';

import { DefaultStorageProvider } from './defaultStorageProvider.js';
import { AssetPath } from './storageProvider.js';

import type { IStorageProvider } from './storageProvider.js';
import type { ProjectContextOptions } from '../host/runtimeContract.js';

/**
 * Process-wide holder (`projectInfo`) of the current project and storage provider, with helpers that set it for a
 * scope. Asset loading resolves @project paths through it.
 *
 * @public @derived reachable
 */
export class ProjectInfo {
  _project: string | null = null;
  _storageProvider: IStorageProvider | null = null;
  _defaultStorageProvider: IStorageProvider | null = null;

  setProject({project, storageProvider}: ProjectContextOptions) {
    this._project = project;
    this._storageProvider = storageProvider;
  }

  resetProject() {
    this._project = null;
    this._storageProvider = null;
  }

  get project() {
    return this._project;
  }

  get storageProvider() {
    if (this._storageProvider) {
      return this._storageProvider;
    }

    this._defaultStorageProvider ??= new DefaultStorageProvider();
    return this._defaultStorageProvider;
  }
}

/** @public */
export const projectInfo = new ProjectInfo();


/** @public */
export function projectContext({project, storageProvider}: ProjectContextOptions): () => void {
  if (projectInfo.project) {
    throw new Error(`Already under project context: ${projectInfo.project}, and trying to set it to ${project}`);
  }

  logger.log(`using project context: ${project}`);
  projectInfo.setProject({project, storageProvider});

  return () => {
    logger.log(`Resetting project context from: ${project}`);
    projectInfo.resetProject();
  };
}


/**
 * Creates a scoped project context disposable.
 *
 * @param options - The project name and storage provider to use
 * @returns A disposable that cleans up the context on dispose
 *
 * @example
 * ```ts
 * {
 *   using context = scopedProjectContext({ project: 'games/my-project', storageProvider });
 *   // do something that requires the project context
 * }
 * ```
 * @public
 */
export function scopedProjectContext({project, storageProvider}: ProjectContextOptions): Disposable {
  const cleanup = projectContext({project, storageProvider});
  return {
    [Symbol.dispose]() {
      cleanup();
    }
  };
}

/**
 * Executes a function within a project context (sync).
 *
 * @gotcha The context ends when `func` returns, so a returned promise runs without it: use `usingProjectContextAsync`.
 *
 * @param func - The function to execute
 * @param options - The project name and storage provider to use
 * @returns The result of the function
 *
 * @example
 * ```ts
 * usingProjectContext(() => {
 *   // do something that requires the project context
 * }, { project: 'games/my-project', storageProvider });
 * ```
 * @internal @derived
 */
export function usingProjectContext<T>(func: () => T, {project, storageProvider}: ProjectContextOptions): T {
  const cleanup = projectContext({project, storageProvider});
  try {
    return func();
  } finally {
    cleanup();
  }
}

/**
 * Resolves a path to a fetch compatible URL using the project's storage provider.
 *
 * @param path - The path to resolve
 * @returns The resolved path
 * @public
 */
export async function resolvePath(path: AssetPath): Promise<AssetPath> {
  const storageProvider = projectInfo.storageProvider;
  if (!storageProvider) {
    throw new Error('No storage provider found');
  }
  return await storageProvider.resolvePath(path);
}

/**
 * Resolves all @engine/ or @project/ paths in the text to their resolved paths.
 *
 * @param text - The text to resolve
 * @returns The resolved text
 * @public
 */
export async function resolveAssetPathsInText(text: string): Promise<string> {
  // Finds @engine/ or @project/ paths in quotes, src attributes or other contexts. An unquoted CSS `url(...)` path
  // (first group, `url(` in any case) stops at `)`, which CSS does not allow there unescaped; elsewhere a file name may
  // hold parentheses.
  const assetPathRegex = /[uU][rR][lL]\(\s*(@(?:engine|project)\/[^"'\s()]+)|(@(?:engine|project)\/[^"\s'<>]+)/g;

  let resolvedContent = text;
  const matches = [...text.matchAll(assetPathRegex)];

  // Process matches in reverse order so earlier indices stay valid
  for (let i = matches.length - 1; i >= 0; i--) {
    const match = matches[i];
    const assetPath = match[1] ?? match[2];
    // The path ends its match in both forms
    const start = match.index + match[0].length - assetPath.length;

    const resolvedPath = await resolvePath(AssetPath.fromString(assetPath));

    resolvedContent =
      resolvedContent.slice(0, start) + resolvedPath.getResolvedPath() + resolvedContent.slice(start + assetPath.length);
  }

  return resolvedContent;
}
