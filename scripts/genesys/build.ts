/**
 * The project's TypeScript build (`pnpm build`): the property metadata generator and `tsc`, then the build stamp.
 *
 * - The pack tsconfig sync runs first (`sync-packs-tsconfig.ts`): `tsc` reads the paths it writes.
 * - The metadata generator writes `src/game-data.ts`. A gate skips it when nothing it reads changed (see {@link runMetadataGate}).
 * - `tsc` starts beside the generator. It reads `src/game-data.ts`, so when the generator rewrote that file, `tsc` is stopped and
 *   runs again; only that run counts. An edit seldom changes the metadata, so `tsc` usually runs once.
 * - The build stamp (`write-build-stamp.ts`) is written when `tsc` passed.
 *
 * The steps and their order are {@link runBuildSteps}, which the SDK's build runs too: its copy of this file, in its own process,
 * with processes it can cancel or with its build service's warm generator and type check, and the game bundle beside `tsc`. The
 * SDK does not run this file; a drift test keeps the two builds the same.
 *
 * The generator and `tsc` run as single Node processes with {@link REALPATH_MEMO_PRELOAD}, and `tsc` as `tsc -b` only when
 * nothing it reads changed since its last passing check ({@link typeCheckStep}). The exit code is non-zero when a step failed, and `tsc`'s output is printed as `tsc` prints it.
 *
 * Node runs this file as it is (`node ./scripts/genesys/build.ts`), with no TypeScript tool: local imports name the `.ts` file.
 */
import { spawn } from 'child_process';
import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';

import { getProjectRoot } from './common.ts';
import { syncPacksTsconfigPaths } from './sync-packs-tsconfig.ts';
import { writeBuildStamp } from './write-build-stamp.ts';

/** The SDK's `generate-property-metadata` script: this script then runs the generator itself, without pnpm. */
export const SDK_METADATA_SCRIPT = 'pnpm exec tsx node_modules/@gnsx/genesys.js/scripts/generate-property-metadata.ts src/game-data.ts';
const GENERATOR = 'node_modules/@gnsx/genesys.js/scripts/generate-property-metadata.ts';
const GAME_DATA = 'src/game-data.ts';

/**
 * Preloaded into the generator and `tsc`: memoises `fs.realpathSync` (and `.native`) for that one run. With `preserveSymlinks`
 * (the SDK tsconfig) TypeScript resolves the real path of a `node_modules` declaration file on every import of it, which was more
 * than half of a `tsc` run against pnpm's linked store, and of a generator scan (6.5 s down to 4.0 s measured). The links do not
 * change during a run, so the answers, and so the outputs, are the same.
 */
export const REALPATH_MEMO_PRELOAD = `data:text/javascript,${encodeURIComponent([
  'import fs from "node:fs";',
  'const memo = (fn) => { const cache = new Map(); return function (p, o) {',
  '  if (o !== undefined || typeof p !== "string") return fn.apply(this, arguments);',
  '  let v = cache.get(p); if (v === undefined) { v = fn.call(this, p); cache.set(p, v); } return v; }; };',
  'const native = fs.realpathSync.native;',
  'fs.realpathSync = Object.assign(memo(fs.realpathSync), { native: memo(native) });',
].join('\n'))}`;

// --- the SDK's source layout --------------------------------------------------------------------------------------------------

/** The SDK tsconfig's `extends`, as `tsconfig.json` names it. */
const SDK_TSCONFIG = /^(?:\.\/)?\.genesys\/sdk\/tsconfig\.json$/;
/** Where the SDK tsconfig's `include` may point: inside the gate's folders ({@link GATE_SCOPE}). */
const SDK_INCLUDE = /^\.\.\/\.\.\/(?:(?:src|test|scripts|packs)\/.*|vite\.config\.ts)$/;

/** JSON with comments and trailing commas (a tsconfig) as JSON. Strings are kept as they are. */
export function stripJsonComments(text: string): string {
  let out = '';
  let pendingComma = -1;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') {
      pendingComma = -1;
      const start = i;
      for (i++; i < text.length && text[i] !== '"'; i++) {
        if (text[i] === '\\') i++;
      }
      out += text.slice(start, i + 1);
    } else if (char === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n' && text[i] !== '\r') i++;
      out += text[i] ?? '';
    } else if (char === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      if (end === -1) return text;
      i = end + 1;
      out += ' ';
    } else {
      if ((char === '}' || char === ']') && pendingComma !== -1) {
        out = out.slice(0, pendingComma) + out.slice(pendingComma + 1);
      }
      if (!/\s/.test(char)) pendingComma = char === ',' ? out.length : -1;
      out += char;
    }
  }
  return out;
}

function readJsonc(file: string): Record<string, unknown> | undefined {
  try {
    const parsed = JSON.parse(stripJsonComments(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''))) as unknown;
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed as Record<string, unknown> : undefined;
  } catch {
    return undefined;
  }
}

/**
 * True when the project's sources are the SDK's: `tsconfig.json` extends the SDK tsconfig and names no files of its own, and that
 * tsconfig includes only folders under `src`, `test`, `scripts` and `packs` (and `vite.config.ts`). Then the gate's walk sees every
 * file the generator and `tsc` read from the project, and `tsc -b`'s up-to-date test covers them. Otherwise the generator runs on
 * every build (its own cache decides), and `tsc` without `-b`.
 */
export function usesSdkSourceLayout(projectRoot: string): boolean {
  const project = readJsonc(path.join(projectRoot, 'tsconfig.json'));
  if (!project || typeof project.extends !== 'string' || !SDK_TSCONFIG.test(project.extends)) return false;
  if (['include', 'files', 'exclude', 'references'].some(key => key in project)) return false;
  const sdk = readJsonc(path.join(projectRoot, '.genesys', 'sdk', 'tsconfig.json'));
  if (!sdk || 'extends' in sdk || 'files' in sdk || 'references' in sdk) return false;
  const include = sdk.include;
  return Array.isArray(include) && include.length > 0 && include.every(entry => typeof entry === 'string' && SDK_INCLUDE.test(entry));
}

// --- the property metadata gate -----------------------------------------------------------------------------------------------
//
// The generator's output depends on the files it scans. When every decorated member it reads is typed in its own file, the
// generator says so in its cache (`decoratedOnly`: the tsconfig's source folders and a digest of the files that match its metadata
// token). Then only those files, the tsconfig and the generator decide the output, and the gate hashes just them ("decorated"
// mode), so an edit to a file with no decorator skips the scan. Otherwise ("program" mode) the gate hashes every source file.
//
// The SDK's build runs this same gate (its copy of {@link runBuildSteps}), on the same cache: a `pnpm build` and the SDK's build
// each skip the scan the other just ran.

/** The gate's cache. */
export const GATE_CACHE = '.intermediate/property-metadata-gate.json';
/** The generator's own cache, which carries its `decoratedOnly` scope. */
const GENERATOR_CACHE = '.intermediate/property-metadata-cache.json';
/** The generator's `PROPERTY_METADATA_SOURCE_TOKEN_RE`: a file without it holds nothing the generator reads. */
export const METADATA_TOKEN = /@(?:[A-Za-z_$][A-Za-z0-9_$]*\.)?(?:property|(?:Server|Client|Multicast|Remote)RPC|SpawnMethod|GameClass|EngineClass|AbstractEngineClass)\b|\bINLINE_PROPERTY_METADATA\b/;
/** Files besides the sources whose content counts: the tsconfigs, the package, the engine's version, generator and data. */
const GATE_INPUTS = [
  'tsconfig.json', '.genesys/sdk/tsconfig.json', 'package.json', 'node_modules/@gnsx/genesys.js/package.json', GENERATOR,
  'node_modules/@gnsx/genesys.js/src/engine-data.ts',
];
/** The SDK tsconfig's `include` as folders and files, until the generator names the project's own. */
export const GATE_SCOPE: { readonly roots: readonly string[]; readonly files: readonly string[] } = { roots: ['packs', 'scripts', 'src', 'test'], files: ['vite.config.ts'] };
const GATE_SOURCE = /\.(?:ts|tsx|mts|cts)$/;

/** The marker of an NCE game (the SDK's `NCE_MARKER_FILE`). */
export const NCE_GAME_MARKER = '.genesys/nce.json';
/** An NCE game's config, which the SDK writes: data and `define*` calls only, unless something put a decorator in it. */
const NCE_STAMPED_CONFIG = 'src/game.config.ts';
const DECORATOR_CALL = /@[A-Za-z_][\w.]*\s*\(/;

/** How the next build decides: `decorated` hashes only the decorated files, `program` every source file. */
export type GateMode = 'decorated' | 'program';

interface GateSnapshot {
  roots: string[];
  files: string[];
  inputs: { name: string; data: Buffer | null }[];
  sources: { path: string; text: string }[];
  /** An NCE game: program mode leaves out its config while that has no decorator. */
  nce: boolean;
  complete: boolean;
}

interface GateCache {
  version?: number;
  input?: string;
  output?: string;
  decoratedOnly?: boolean;
  roots?: string[];
  files?: string[];
}

const digestOf = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex');
const readJson = (file: string): unknown => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
  } catch {
    return undefined;
  }
};
const readOrNullAsync = (file: string): Promise<Buffer | null> => fs.promises.readFile(file).then(data => data, () => null);
async function readJsonAsync(file: string): Promise<unknown> {
  try {
    return JSON.parse(await fs.promises.readFile(file, 'utf8')) as unknown;
  } catch {
    return undefined;
  }
}
const isStringList = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === 'string');
const sameList = (a: string[], b: string[]): boolean => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

// The walk and the reads are asynchronous: the SDK runs this gate in the desktop app's main process too.
/** Whether the walk covered the tree without crossing directory links. */
async function gateWalk(dir: string, out: string[], match: RegExp = GATE_SOURCE): Promise<boolean> {
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT';
  }
  let complete = true;
  for (const entry of entries) {
    // As the tsconfig's wildcards: no `node_modules`, nothing whose name starts with a dot (the bundler's `.virtual-entry.ts`).
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!await gateWalk(file, out, match)) complete = false;
    } else if (entry.isSymbolicLink()) {
      // TypeScript can discover new files through directory junctions and symlinks, including links back into the tree.
      const target = await fs.promises.stat(file).catch(() => null);
      if (!target || target.isDirectory()) complete = false;
      else if (match.test(entry.name)) out.push(file);
    } else if (match.test(entry.name)) {
      out.push(file);
    }
  }
  return complete;
}

async function gateSnapshot(root: string, scope: { roots: string[]; files: string[] }): Promise<GateSnapshot> {
  const found: string[] = [];
  let complete = true;
  for (const dir of scope.roots) {
    if (!await gateWalk(path.join(root, dir), found)) complete = false;
  }
  for (const file of scope.files) {
    if (await fs.promises.stat(path.join(root, file)).then(stat => stat.isFile(), () => false)) found.push(path.join(root, file));
  }
  const paths = [...new Set(found.map(file => path.relative(root, file).replace(/\\/g, '/')))].sort();
  // A file deleted since the walk (a checkout, an agent's edit) is left out, as the next walk would.
  const texts = await Promise.all(paths.map(file => fs.promises.readFile(path.join(root, file), 'utf8').catch(() => null)));
  const inputs = await Promise.all(GATE_INPUTS.map(async name => ({ name, data: await readOrNullAsync(path.join(root, name)) })));
  const nce = await fs.promises.access(path.join(root, NCE_GAME_MARKER)).then(() => true, () => false);
  const sources = paths.flatMap((file, index) => {
    const text = texts[index];
    return text === null || text === undefined ? [] : [{ path: file, text }];
  });
  return { ...scope, inputs, sources, nce, complete };
}

/** The files the generator's decorated scope covers: its token files, under its own path filters, without its output. */
function gateDecorated(root: string, snapshot: GateSnapshot): { path: string; text: string }[] {
  return snapshot.sources.filter(source => {
    const absolute = path.join(root, source.path).replace(/\\/g, '/');
    if (source.path === GAME_DATA || absolute.endsWith('/auto-imports.ts')) return false;
    if (['/node_modules/', '.test.', '/demos/', '/test/'].some(part => absolute.includes(part))) return false;
    return METADATA_TOKEN.test(source.text);
  });
}

/** Every source file but the generator's output, and an NCE game's config while it has no decorator. */
function gateProgram(snapshot: GateSnapshot): { path: string; text: string }[] {
  return snapshot.sources.filter(source => source.path !== GAME_DATA
    && !(snapshot.nce && source.path === NCE_STAMPED_CONFIG && !DECORATOR_CALL.test(source.text)));
}

function gateDigest(root: string, snapshot: GateSnapshot, decoratedOnly: boolean): string {
  const hash = createHash('sha256').update(`property-metadata-gate/1\0${decoratedOnly ? 'decorated' : 'program'}\0`);
  for (const input of snapshot.inputs) hash.update(`${input.name}\0`).update(input.data ?? 'missing').update('\0');
  const sources = decoratedOnly ? gateDecorated(root, snapshot) : gateProgram(snapshot);
  for (const source of sources) hash.update(`${source.path}\0`).update(source.text).update('\0');
  return hash.digest('hex');
}

/** The generator's `decoratedSourcesDigest`, over the snapshot. */
function gateDecoratedSourcesDigest(root: string, snapshot: GateSnapshot): string {
  const hash = createHash('sha256');
  for (const name of ['tsconfig.json', '.genesys/sdk/tsconfig.json']) {
    const data = snapshot.inputs.find(input => input.name === name)?.data;
    hash.update(`${name}\0${data ? data.toString('utf8') : 'missing'}\0`);
  }
  for (const source of gateDecorated(root, snapshot)) hash.update(`${source.path}\0${source.text}\0`);
  return hash.digest('hex');
}

/** The gate's cache entry after a generator run on `snapshot` (read before the run, so an edit during the run misses next time). */
function gateEntryAfterRun(root: string, snapshot: GateSnapshot, generatorCache: unknown, output: string): GateCache {
  const generator = (generatorCache ?? {}) as { outputDigest?: unknown; decoratedOnly?: { roots?: unknown; files?: unknown; digest?: unknown } };
  const scope = generator.decoratedOnly;
  if (!scope || !isStringList(scope.roots) || !isStringList(scope.files) || typeof scope.digest !== 'string' || generator.outputDigest !== output) {
    return { version: 1, input: gateDigest(root, snapshot, false), output, decoratedOnly: false, roots: snapshot.roots, files: snapshot.files };
  }
  const decoratedOnly = sameList(scope.roots, snapshot.roots) && sameList(scope.files, snapshot.files) && scope.digest === gateDecoratedSourcesDigest(root, snapshot);
  return { version: 1, input: gateDigest(root, snapshot, decoratedOnly), output, decoratedOnly, roots: scope.roots, files: scope.files };
}

/**
 * Runs the generator unless nothing its output depends on changed since the last run: the same inputs (in the cached mode) and
 * the same `src/game-data.ts` it wrote. Returns whether it ran, and the mode the next build decides in. Use it only for a project
 * with the SDK's source layout ({@link usesSdkSourceLayout}): the walk must see every file the generator reads.
 */
export async function runMetadataGate(
  root: string,
  generate: () => Promise<void>,
  log: (line: string) => void = line => console.log(line),
): Promise<{ ran: boolean; mode: GateMode }> {
  const cachePath = path.join(root, GATE_CACHE);
  const cached = ((await readJsonAsync(cachePath)) ?? {}) as GateCache;
  const scope = isStringList(cached.roots) && isStringList(cached.files) ? { roots: cached.roots, files: cached.files } : { roots: [...GATE_SCOPE.roots], files: [...GATE_SCOPE.files] };
  const snapshot = await gateSnapshot(root, scope);
  if (!snapshot.complete) {
    await generate();
    return { ran: true, mode: 'program' };
  }
  const current = await readOrNullAsync(path.join(root, GAME_DATA));
  const decoratedOnly = cached.decoratedOnly === true;
  if (cached.version === 1 && current !== null && cached.output === digestOf(current) && cached.input === gateDigest(root, snapshot, decoratedOnly)) {
    log('Property metadata unchanged: skipped the scan.');
    return { ran: false, mode: decoratedOnly ? 'decorated' : 'program' };
  }
  await generate();
  let entry: GateCache = {};
  try {
    const output = digestOf(await fs.promises.readFile(path.join(root, GAME_DATA)));
    entry = gateEntryAfterRun(root, snapshot, await readJsonAsync(path.join(root, GENERATOR_CACHE)), output);
    await fs.promises.mkdir(path.dirname(cachePath), { recursive: true });
    await fs.promises.writeFile(cachePath, `${JSON.stringify(entry, null, 2)}\n`);
  } catch {
    // The gate's cache is best effort: without it the next build scans again.
  }
  return { ran: true, mode: entry.decoratedOnly ? 'decorated' : 'program' };
}

// --- child processes ----------------------------------------------------------------------------------------------------------

/** Runs a command in the project, its output collected (both streams, in order). `stop()` ends it. */
function runStep(root: string, command: string, args: string[]): RunningStep {
  // pnpm is a `.cmd` on Windows, run through the shell as one command line (its arguments here need no quoting); Node itself is
  // run by path, with no shell.
  const options = { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] as ['ignore', 'pipe', 'pipe'] };
  const child = command !== process.execPath && process.platform === 'win32'
    ? spawn([command, ...args].join(' '), { ...options, shell: true })
    : spawn(command, args, options);
  const chunks: Buffer[] = [];
  child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
  child.stderr.on('data', (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<StepResult>(resolve => {
    child.on('error', error => resolve({ code: 1, output: `${Buffer.concat(chunks).toString('utf8')}${String(error)}\n` }));
    child.on('close', code => resolve({ code, output: Buffer.concat(chunks).toString('utf8') }));
  });
  return { done, stop: () => child.kill() };
}

/**
 * What an install or a dependency change touches. `tsc -b` checks only the project's own files, so these send it to plain `tsc`
 * (and drop a project from the SDK's build service).
 */
export const DEPENDENCY_MARKERS = ['package.json', 'pnpm-lock.yaml', 'node_modules/.modules.yaml'] as const;
const TS_BUILD_INFO = '.intermediate/tsconfig.tsbuildinfo';
/** The digest of what `tsc` read in its last check that passed ({@link typeCheckStep}). */
export const TSC_INPUTS = '.intermediate/tsc-inputs.json';
/** Files `tsc` may read in the project's folders: sources, and the JSON and JavaScript they import. */
const TSC_INPUT_FILE = /\.(?:[cm]?[jt]sx?|json)$/;

/**
 * True when `tsc -b` may decide the check as far as the tools go: the project has the SDK's layout ({@link usesSdkSourceLayout}),
 * the build info exists and no dependency changed since it was written. {@link typeCheckStep} also asks that no input changed.
 */
export function mayUseTscBuildMode(root: string, sdkLayout: boolean): boolean {
  if (!sdkLayout) return false;
  const buildInfo = fs.statSync(path.join(root, TS_BUILD_INFO), { throwIfNoEntry: false });
  if (!buildInfo) return false;
  return DEPENDENCY_MARKERS.every(marker => {
    const changed = fs.statSync(path.join(root, marker), { throwIfNoEntry: false });
    return !changed || changed.mtimeMs < buildInfo.mtimeMs;
  });
}

/** What the last `tsc` read, from its build info: the files outside `node_modules`, and whether a package was linked. */
export interface LastTscReads {
  /** Project-relative (`/`), files outside the project included (`../shared/x.ts`). */
  files: string[];
  /**
   * A file came through a package that resolves outside `node_modules` (a `link:` dependency such as a local engine): its files
   * change without an install, so no dependency marker shows it.
   */
  linked: boolean;
}

/**
 * {@link LastTscReads} from the build info, or none when there is none (or it cannot be read). Read without blocking: the build info
 * of a game is megabytes, and the SDK's desktop app runs this on its main process.
 */
export async function lastTscReads(root: string): Promise<LastTscReads | null> {
  const buildInfo = path.join(root, TS_BUILD_INFO);
  let fileNames: unknown;
  try {
    fileNames = (JSON.parse(await fs.promises.readFile(buildInfo, 'utf8')) as { fileNames?: unknown } | null)?.fileNames;
  } catch {
    return null;
  }
  if (!Array.isArray(fileNames)) return null;
  const files: string[] = [];
  const packages = new Set<string>();
  for (const name of fileNames) {
    if (typeof name !== 'string') continue;
    const absolute = path.resolve(path.dirname(buildInfo), name).replace(/\\/g, '/');
    const at = absolute.indexOf('/node_modules/');
    if (at < 0) {
      files.push(path.relative(root, absolute).replace(/\\/g, '/'));
      continue;
    }
    const rest = absolute.slice(at + '/node_modules/'.length).split('/');
    packages.add(`${absolute.slice(0, at)}/node_modules/${rest[0].startsWith('@') ? `${rest[0]}/${rest[1]}` : rest[0]}`);
  }
  const reals = await Promise.all([...packages].map(folder => fs.promises.realpath(folder).catch(() => null)));
  const linked = reals.some(real => real !== null && !/[\\/]node_modules[\\/]/.test(real));
  return { files, linked };
}

/** Files read at once while hashing (the digest stays in path order). */
const DIGEST_READ_BATCH = 64;

/**
 * A digest of the content `tsc` reads in the project, and whether those inputs can safely be reused. The files are every
 * source, JSON and JavaScript file under the SDK tsconfig's folders, a vendored
 * runtime, the SDK's own folder and the tsconfigs, and every file outside `node_modules` the last `tsc` read (its build info):
 * imports that leave those folders (a pack's `catalogue.json`, `../shared/x.ts`). `tsc -b` decides by modified times and only for
 * the tsconfig's root files, so it misses an imported `.json` that changed and a file whose time is older than the build info
 * (unpacked, restored, or saved while `tsc` ran); content is what this compares. A file `tsc` read that is gone is hashed as gone.
 * If the last check read a file outside the walked folders, another file there may take precedence in module resolution.
 * The digest cannot see that new candidate, so build mode needs a complete walk with no external reads or linked packages.
 */
export async function typeCheckInputs(root: string): Promise<{ digest: string; canReuse: boolean }> {
  const found: string[] = [];
  let complete = true;
  for (const dir of ['src', 'test', 'scripts', 'vendor', '.genesys/sdk']) {
    if (!await gateWalk(path.join(root, dir), found, TSC_INPUT_FILE)) complete = false;
  }
  // A pack's assets are not read by `tsc` unless imported (then the build info lists them): its `src` is (`packs/*/src/**/*`).
  const packs = await fs.promises.readdir(path.join(root, 'packs'), { withFileTypes: true }).catch(() => [] as fs.Dirent[]);
  for (const pack of packs) {
    if (pack.isSymbolicLink()) complete = false;
    if (pack.isDirectory() && !await gateWalk(path.join(root, 'packs', pack.name, 'src'), found, TSC_INPUT_FILE)) complete = false;
  }
  for (const file of ['tsconfig.json', 'vite.config.ts']) {
    if (await fs.promises.stat(path.join(root, file)).then(stat => stat.isFile(), () => false)) found.push(path.join(root, file));
  }
  const last = await lastTscReads(root);
  const walked = found.map(file => path.relative(root, file).replace(/\\/g, '/'));
  // On a file system that ignores case, the build info names files in lower case: a walked `src/Game.ts` is its `src/game.ts`.
  const folded = new Set(walked.map(file => file.toLowerCase()));
  const outside = (last?.files ?? []).filter(file => !folded.has(file.toLowerCase()));
  const paths = [...new Set([...walked, ...outside])].sort();
  const hash = createHash('sha256').update('tsc-inputs/2\0');
  for (let start = 0; start < paths.length; start += DIGEST_READ_BATCH) {
    const batch = paths.slice(start, start + DIGEST_READ_BATCH);
    const contents = await Promise.all(batch.map(file => fs.promises.readFile(path.resolve(root, file)).catch(() => null)));
    batch.forEach((file, index) => {
      const content = contents[index];
      hash.update(`${file}\0`);
      if (content) hash.update('+').update(content);
      else hash.update('-');
      hash.update('\0');
    });
  }
  return { digest: hash.digest('hex'), canReuse: complete && last !== null && !last.linked && outside.length === 0 };
}

/** A `tsc` run: the command, and {@link settle} once it ended. */
export interface TypeCheckStep {
  file: string;
  args: string[];
  /** Records the inputs read before the run when it passed (the next check may then use `tsc -b`), and forgets them when not. */
  settle(passed: boolean): Promise<void>;
}

/**
 * `tsc` as one process, for the Node binary `node`: the project's own TypeScript, as `tsc -b` only when {@link mayUseTscBuildMode},
 * the last check's resolution can be tracked, and the inputs' digest ({@link typeCheckInputs}, taken now, before `tsc` reads them) is
 * the one the last passing check recorded. Otherwise plain `tsc`, which compares every file's content with its build info. `restart`: a check run again because
 * `src/game-data.ts` changed under the first one, never `tsc -b` (that file can be older than the build info the first run wrote).
 */
export async function typeCheckStep(root: string, node: string, sdkLayout: boolean, options: { restart?: boolean } = {}): Promise<TypeCheckStep> {
  const tscBin = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc');
  if (!fs.existsSync(tscBin)) return { file: 'pnpm', args: ['exec', 'tsc'], settle: async () => undefined };
  const command = [node, ['--import', REALPATH_MEMO_PRELOAD, tscBin]] as const;
  if (!sdkLayout) return { file: command[0], args: [...command[1]], settle: async () => undefined };
  const { digest, canReuse } = await typeCheckInputs(root);
  const recorded = (readJson(path.join(root, TSC_INPUTS)) as { digest?: unknown } | undefined)?.digest;
  const buildMode = options.restart !== true && canReuse && recorded === digest && mayUseTscBuildMode(root, sdkLayout);
  const record = path.join(root, TSC_INPUTS);
  return {
    file: command[0],
    args: [...command[1], ...(buildMode ? ['-b'] : [])],
    settle: async passed => {
      try {
        if (!passed) {
          await fs.promises.rm(record, { force: true });
          return;
        }
        await fs.promises.mkdir(path.dirname(record), { recursive: true });
        await fs.promises.writeFile(record, `${JSON.stringify({ version: 1, digest })}\n`);
      } catch {
        // Best effort: without the record the next check runs plain `tsc`.
      }
    },
  };
}

/** A project's `package.json` scripts, or none. */
function projectScripts(root: string): Record<string, unknown> {
  return ((readJson(path.join(root, 'package.json')) ?? {}) as { scripts?: Record<string, unknown> }).scripts ?? {};
}

/** Whether the project's generator follows the inputs tracked by the SDK's metadata gate. */
export function usesSdkMetadataGenerator(root: string): boolean {
  return projectScripts(root)['generate-property-metadata'] === SDK_METADATA_SCRIPT;
}

/**
 * The generator as one process, for the Node binary `node`: with the SDK's `generate-property-metadata` script, Node runs tsx on
 * the engine's generator itself (Node does not strip types under `node_modules`), without pnpm; a changed script runs through pnpm.
 */
export function metadataGeneratorCommand(root: string, node: string): [string, string[]] {
  return usesSdkMetadataGenerator(root)
    ? [node, ['--import', REALPATH_MEMO_PRELOAD, '--import', 'tsx', GENERATOR, GAME_DATA]]
    : ['pnpm', ['run', 'generate-property-metadata']];
}

// --- the build steps ---------------------------------------------------------------------------------------------------------

/** What a step reports, as its process gives it: the exit code and the output (both streams, in order). */
export interface StepResult {
  code: number | null;
  output: string;
}

/** A started step. `stop()` ends it; its `done` then settles or rejects, and is not read. */
export interface RunningStep {
  done: Promise<StepResult>;
  stop(): void;
}

/**
 * Each step of {@link runBuildSteps} as it starts or ends, in order: `typeCheck:start` (the type check started; before the
 * generator when it may run beside it), `generate:start` and `generate:end` (the generator ran) or `generate:skipped` (the gate
 * skipped it), `metadataReady` (`src/game-data.ts` is final), `typeCheck:stop` (stopped, to run again on the new metadata),
 * `typeCheck:end`.
 */
export type BuildStepEvent = 'typeCheck:start' | 'generate:start' | 'generate:end' | 'generate:skipped' | 'metadataReady' | 'typeCheck:stop' | 'typeCheck:end';

/**
 * How {@link runBuildSteps} runs each step. This file's {@link build} runs processes; the SDK's build runs the same sequence (its
 * copy of this file) with processes it can cancel, or with its build service's warm generator and type check.
 */
export interface BuildStepRunners {
  /** The generator, once: `src/game-data.ts` is written when it passed. */
  generate(): Promise<StepResult>;
  /**
   * Starts the type check. `restart`: it runs again because the generator rewrote `src/game-data.ts` while the first one ran; it
   * must then read every file (never `tsc -b`).
   */
  typeCheck(options: { restart: boolean }): RunningStep;
  /**
   * The type check may start beside the generator (a process of its own). False waits for the generator: a warm check shares
   * the generator's thread in the SDK's build service, and is then final.
   */
  typeCheckEarly: boolean;
  /** Each step's output, as the step printed it, and the build's own lines. */
  print(text: string): void;
  /** Once `src/game-data.ts` is final for this build, and whether the generator ran: the SDK starts the game bundle then. */
  onMetadataReady?(gate: { ran: boolean }): void;
  /** Each step as it starts or ends (a drift test compares the SDK's build with this file's). */
  onStep?(event: BuildStepEvent): void;
}

export type BuildStepsResult = { ok: true } | { ok: false; step: 'generate' | 'typeCheck'; result: StepResult };

/**
 * The project's build steps, in their one order: the metadata gate and generator, with the type check beside them when it may
 * start early (stopped and run again when the generator rewrote `src/game-data.ts`, which it reads), then the type check's result.
 * The caller writes the build stamp when the steps passed. A step that fails returns its result; a runner that throws (a
 * cancel) stops the type check and throws.
 */
export async function runBuildSteps(root: string, runners: BuildStepRunners): Promise<BuildStepsResult> {
  const step = (event: BuildStepEvent): void => runners.onStep?.(event);
  const sdkLayout = usesSdkSourceLayout(root);
  const sdkGenerator = usesSdkMetadataGenerator(root);
  const startTypeCheck = (restart = false): RunningStep => {
    step('typeCheck:start');
    const started = runners.typeCheck({ restart });
    // Read later, or never when stopped: a rejection meanwhile (a cancel) is not unhandled.
    started.done.catch(() => undefined);
    return started;
  };
  let tsc: RunningStep | null = null;
  const stopTypeCheck = async (): Promise<void> => {
    if (!tsc) return;
    const stopped = tsc;
    tsc = null;
    step('typeCheck:stop');
    stopped.stop();
    await stopped.done.catch(() => undefined);
  };

  const gameDataBefore = await readOrNullAsync(path.join(root, GAME_DATA));
  // A custom generator can change any source file; only the SDK's generator writes just game-data.ts among the checked inputs.
  if (sdkGenerator && gameDataBefore !== null && runners.typeCheckEarly) tsc = startTypeCheck();
  const failed: { result: StepResult | null } = { result: null };
  const generate = async (): Promise<void> => {
    step('generate:start');
    const result = await runners.generate();
    runners.print(result.output);
    step('generate:end');
    if (result.code !== 0) {
      failed.result = result;
      throw new Error(`generate-property-metadata failed (exit ${result.code})`);
    }
  };
  let ran = true;
  try {
    if (sdkLayout && sdkGenerator) ran = (await runMetadataGate(root, generate, line => runners.print(`${line}\n`))).ran;
    else await generate();
  } catch (error) {
    await stopTypeCheck();
    if (failed.result) return { ok: false, step: 'generate', result: failed.result };
    throw error;
  }
  if (!ran) step('generate:skipped');
  const gameDataAfter = await readOrNullAsync(path.join(root, GAME_DATA));
  step('metadataReady');
  runners.onMetadataReady?.({ ran });
  let restart = false;
  if (tsc && (gameDataAfter === null || !gameDataBefore?.equals(gameDataAfter))) {
    runners.print('Property metadata changed while tsc ran: checking again.\n');
    await stopTypeCheck();
    restart = true;
  }
  const checked = await (tsc ?? startTypeCheck(restart)).done;
  runners.print(checked.output);
  step('typeCheck:end');
  return checked.code === 0 ? { ok: true } : { ok: false, step: 'typeCheck', result: checked };
}

// --- the build ----------------------------------------------------------------------------------------------------------------

/** `tsc` as {@link typeCheckStep} has it, in a process of this script's; its inputs are recorded when it passed. */
function runTypeCheck(root: string, sdkLayout: boolean, options: { restart: boolean }): RunningStep {
  let stopped = false;
  let running: RunningStep | null = null;
  const done = (async (): Promise<StepResult> => {
    const step = await typeCheckStep(root, process.execPath, sdkLayout, options);
    if (stopped) return { code: null, output: '' };
    running = runStep(root, step.file, step.args);
    const result = await running.done;
    await step.settle(result.code === 0);
    return result;
  })();
  return {
    done,
    stop: () => {
      stopped = true;
      running?.stop();
    },
  };
}

/** `pnpm build`: the pack paths, {@link runBuildSteps} with this script's own processes, then the build stamp. Returns the exit code. */
export async function build(root: string, onStep?: (event: BuildStepEvent) => void): Promise<number> {
  await syncPacksTsconfigPaths(root);
  const sdkLayout = usesSdkSourceLayout(root);
  const result = await runBuildSteps(root, {
    generate: () => runStep(root, ...metadataGeneratorCommand(root, process.execPath)).done,
    typeCheck: options => runTypeCheck(root, sdkLayout, options),
    typeCheckEarly: true,
    print: text => {
      process.stdout.write(text);
    },
    ...(onStep ? { onStep } : {}),
  });
  if (!result.ok) {
    if (result.step === 'generate') console.error(`generate-property-metadata failed (exit ${result.result.code})`);
    return result.result.code ?? 1;
  }
  writeBuildStamp(root);
  return 0;
}

// Node sets `import.meta.main` for the file it was asked to run, even through a link. The SDK's CLI bundles this code into its
// own file and sets it to `false` there (`tsup.config.ts`).
if (import.meta.main) {
  build(getProjectRoot()).then(code => {
    process.exitCode = code;
  }, (error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
