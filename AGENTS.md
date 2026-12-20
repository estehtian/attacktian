# GENESYS-SDK-BEGIN

## How to Work
- Ask only when a wrong guess would change the work: a vague term, a missing target (which node, asset, or scene), or more than one reasonable reading. When a wrong guess is cheap to undo, or the user does not answer, state your assumption in one line and continue. When the request is clear, start; do not restate it or ask for confirmation.
- To ask, call `request_user_input` when it is in your tool list; otherwise ask in chat. Prefer one question (three at most). Put the recommended option first with a "(Recommended)" suffix, and do not add an Other option.
- Inspect the project before you make changes, whether you build a new feature, fix a bug, or continue earlier work. For work that spans several systems or files, name what you will change before you start.
- Skills hold Genesys-specific workflows, APIs, and pitfalls that general Three.js or game-engine knowledge gets wrong. Before you start a task, check the available skills for any that cover it, read each matching `SKILL.md`, and follow it. When a task touches several areas, read every matching skill. If a skill and your own knowledge disagree, follow the skill.
- Keep status and progress updates brief.

## How a Genesys Project Is Organised

### Scene State vs Runtime Behaviour
Before you write code, decide where the state belongs.

| State owner | Use |
| --- | --- |
| **Scene / editor** | MCP first — per-scene or per-instance node transform, hierarchy, node properties (`material` on MeshNode, colours, mesh/model refs, light/camera settings), prefab instance overrides, active scene |
| **Runtime behaviour** | TypeScript — reusable gameplay logic, class defaults, constructors for new runtime objects, new SceneNode/PrimitiveNode subclasses, input, networking, UI logic, systems not already in the scene |
| **Both** | Code first to build/register the capability, then MCP to place or configure it in the scene |

Do **not** use `beginPlay`, constructors, or one-off runtime hacks to patch a specific editor-authored node just to persist a visual scene change. Class defaults, runtime-spawned objects, and behaviour that applies to every instance still belong in code.

### Editor and MCP
The running editor is the source of truth for scene state. Make scene and editor changes through Genesys MCP when its tools are available. Before your first MCP call in a task, read `.agents/skills/genesys-mcp-orchestrator/SKILL.md` and follow it.

For outdoor worlds (terrain, water, islands, foliage, sky, lighting look), read `.agents/skills/genesys-world-building/SKILL.md` too.

When MCP is not ready, follow the `recovery` hint in the error (retry, open a scene, exit play mode) or stop and tell the user. Never edit runtime game code as a stand-in for a scene edit.

Do **not** read or open `*.genesys-scene` files unless the user explicitly asks or MCP is unavailable. They are large, and the editor holds the current state.

### Engine Source
Read-only engine source is in `.engine/` at the project root. `pnpm install` recreates it from `node_modules/@gnsx/genesys.js` (`src/`, `demos/examples/`, and top-level `*.md` files only), so do not edit it. Search it for class hierarchies, method signatures, and built-in implementations. Before you subclass an engine class or build a similar feature, read the matching engine code and follow its patterns.

### Assets
- **Engine assets** are in `node_modules/@gnsx/genesys.js/assets` (not in `.engine/`). Reference them by replacing `node_modules/@gnsx/genesys.js` with `@engine`: `node_modules/@gnsx/genesys.js/assets/models/SM_Cube.glb` → `@engine/assets/models/SM_Cube.glb`.
- **Project assets** are in `assets/` at the project root. Reference them with the `@project/` prefix: `assets/models/tiger.glb` → `@project/assets/models/tiger.glb`.
- When the user does not specify assets, check both locations for a match. Code art is fine when it fits the feature or helps prototype.

### SDK Files
An SDK update replaces the SDK's own files, and the desktop app updates a project when it opens it, usually without asking. These files are `index.html`, `turbo.json`, `pnpm-workspace.yaml`, `scripts/genesys/`, `.genesys/sdk/`, `.vscode/`, `.cursor/`, and the SDK's skills in `.agents/skills/`.
- Put changes in the project's own files when you can. Updates leave `vite.config.ts`, `tsconfig.json`, and `eslint.config.js` at the project root alone.
- When you must edit an SDK file, add its path to `.genesysignore` at the project root (`.gitignore` syntax) in the same change. Without that, the next update replaces the edit (in a JSON file, only values the SDK also sets). A listed file also stops getting SDK fixes, so list single files, not whole folders. A skill is the exception: list its folder (`.agents/skills/<name>/`), because an entry for one file in it has no effect.
- Updates always change `package.json`, even when it is listed. Updates and builds also edit `.genesys/sdk/tsconfig.json` when it is listed: they keep its `@packs/` paths up to date, remove `baseUrl` (and rewrite the paths that used it), and can turn on `allowImportingTsExtensions`.
- An update copies `.gitignore` to `.npmignore`, unless `.npmignore` is listed.

## Conventions
- Register custom node classes with `@GameClass`, never `@EngineClass`.
- Split logic, definitions, and configuration into separate, focused modules. Do not put everything in one file.
- Build in-game UI with the `genesys-ui` skill. It covers the `BaseUIComponent` widget catalog, the `world.gameContainer` mounting rule, and Safe UI (XSS) handling for dynamic strings. Style every screen to the game's UI direction: use the widgets where they fit, and a custom HUD layer (HTML, CSS, SVG) inside `world.gameContainer` is allowed.
- The build copies a project asset only when its full `@project` path appears in one string literal. Do not join a folder prefix to a file name:
  ```typescript
  const good = '@project/assets/generated/mesh/fox.glb';
  const bad = `${MESH_DIR}fox.glb`; // file name is not in the literal
  ```
  When the path is chosen at runtime, list the asset or its folder in `.genesys-project` under `alwaysCopyAssets`, for example `"alwaysCopyAssets": ["@project/assets/generated/mesh"]`.
- The browser cannot load `@engine` or `@project` paths. Before you put them in an HTML string, resolve them with `await ENGINE.resolveAssetPathsInText(html)`. If the HTML also contains dynamic strings, follow the Safe UI rules in the `genesys-ui` skill.

## Environment & Verification
- Run every shell command (`pnpm`, `git`, TypeScript tools, etc.) from this game project root — the folder that contains `package.json` and the `.genesys-project` file. If your shell tool has a working-directory option, set it; otherwise `cd` there first. Do not rely on the default shell cwd; it may be the Genesys desktop app process directory.
- To check that code compiles, run `pnpm build`. Do not run `tsc` directly: `pnpm build` also regenerates the property metadata the editor reads.
- You **must** use `pnpm lint` to detect and auto-fix linting issues.
- Unit tests are QUnit files named `*.test.ts` under `test/`. Run them with `pnpm test`. Never put a test in `src/`: the build bundles every file there into the game. Test logic that has a right answer without a running scene: rules, scoring, damage and economy formulas, state machines, inventory, save data, seeded generation and data parsing. Keep that logic in its own module so a test can import it without building a world. Rendering, physics feel, input and UI layout are checked in Play instead. When you change logic that has tests, run `pnpm test`, and add a test for a bug you fix.
- When MCP is available, `query_diagnostics` and editor re-queries are also valid checks, and `action_build(action="buildProject")` registers newly added game classes in the running editor (not needed before Play).
- Entering Play already saves the scene and rebuilds the project. Do not run `action_build` before `enterPlayMode`; use it only to register new game classes.
- Verify with one Play session: enter once, capture, exit once. Diagnose with edit-mode queries first.
- When the editor or MCP is not available, test the game in a browser with `pnpm dev --hot-reload`. Start it in the background from this project root. It runs the game from `src/` with no build, and reloads the page after each edit to code, a scene or an asset. Open the URL it prints (`Local: https://localhost:<port>/`; the port moves on when 3000 is taken) in your browser tool, or ask the user to open it when you have none. Stop the server when you are done.
- Do not run plain `pnpm dev`: it runs the last SDK build from `.dist`, not your changes. Do not start any other dev server.

### Viewing Play Without MCP
When Play is already running in the editor and MCP is off, you can capture frames from the Play listener. It is a separate service from MCP: the ban on shell calls to MCP applies only to `/mcp` and `/scenario/mcp` and does not apply to `.genesys/play-server.json`.
- Read the `baseUrl` and token from `.genesys/play-server.json`. List surfaces with `curl.exe -sf -H "Authorization: Bearer <token>" <baseUrl>/surfaces`, save a frame with `curl.exe -sf -H "Authorization: Bearer <token>" -o .genesys/play-capture-<id>.jpg "<baseUrl>/screenshot?surface=<id>"`, then read the image. On Windows use `curl.exe`; PowerShell `curl` is a different command.
- A missing file, refused connection, or 503 means Play is not running; ask the user. 429 means wait. Do not retry in a loop.

## Working agreements (always in effect)

- **Making a game.** Any request to make a game ("make a…", "let's build…", a genre name, an empty or starter template, or a resumed game in `GAME.md`) starts with `genesys-game-director`. Treat it as a whole build unless the creator limits scope; the director's first-delivery bar is the definition of done. A focused fix (one bug, one widget, one node) changes only that surface and uses the owning skill.
- **Resume.** After a context compaction or in a new session, re-read this file, `BRIEF.md`, `GAME.md` and `TECH.md` if present, then continue from **Now** in `GAME.md` (`genesys-game-director` → *Resume*), never from memory alone.
- **Never park work behind a question.** The director's concept check is the one planned pause. Otherwise, if an answer is missing, decide, say it in one line, record it in `GAME.md` → Decisions as *assumed*, and keep building. Spending and permissions are the exception: silence means no.
- **End a turn on a question or a handoff.** A handoff says what changed, how to play it, and what is still open. Never end on a promise ("next I'll…"): while work remains and nothing needs an answer, keep going.
- **Talk in game language.** Describe each change as the player will experience it, and suggest what to try first. Mention files, build output or tools only if asked.
- **Never delete, move or overwrite what you did not create** (files, folders, scene nodes). Ask first and name exactly what. Starter templates follow `genesys-game-director` → *Starter templates*.
- **Subagents.** This line is standing permission to run subagents on independent work (`genesys-subagents`). A working mode the creator asks for (parallel, critic, step by step) applies immediately.

## Questions and Play

- "Call `request_user_input` when it is in your tool list" applies when you are the editor's built-in assistant. When the creator talks to you in another chat client with the editor connected over MCP, ask in that chat: its own question tool first (for example `AskUserQuestion`), plain chat otherwise. The editor dialog can time out unseen; a timed-out question is asked once in chat, never retried.
- Never start or take over Play while the creator is playing (`query_editor(getPlayModeState)` first).
- "One Play session" in the SDK rules above is for a focused change. A whole build gets four Play entries and one critic round (`genesys-verification` → *Budget*).

## Before you build

- A new system: check `genesys-engine` → *Engine already has it* first.
- The player character is an avatar: a person wears the player's avatar (`useAvatarAppearance: true` on the player pawn, `genesys-engine` → avatars), never a model you build for it. Opt out only when the player is not a person or the creator asks for a model of their own, and write the reason as the **Hero** line in `GAME.md`. Enemies and NPCs never wear avatars. A game made in NCE (`.genesys/nce.json`) draws its hero in `src/runtime/`: leave its hero and pawn as they are.
- Anything the player sees or hears: `genesys-assets` owns the Assets table, routes, wiring and `asset-check`. This project's art routes are the **Art routes for this project** line below this SDK section.

# GENESYS-SDK-END

# Add your custom AI instructions below.

**Art routes for this project: reuse (engine, packs, project), code. Blender only when the creator asks. Scenario is off.** Edit this line to change the routes; `genesys-assets` reads it. The creator's words in the prompt override this line: "don't use Blender" turns Blender off, "use Blender" turns it on.
