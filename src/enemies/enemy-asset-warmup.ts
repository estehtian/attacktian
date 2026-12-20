/**
 * Preloads enemy-related assets so the first Start does not pay cold-load cost.
 * Progress is discrete (completed steps / total steps).
 */

import * as ENGINE from '@gnsx/genesys.js';

export type WarmupProgressCallback = (done: number, total: number, label: string) => void;

const DEFAULT_ENEMY_PREFAB = '@project/assets/prefabs/fps-enemy-pawn.prefab.json';

/** The enemy body (the stock mannequin, which also holds the locomotion clips), and the combat clips. */
const ENEMY_MODEL_PATHS = [
  '@engine/assets/character/mannequin.glb',
  '@project/assets/models/ual-combat.glb',
] as const;

const ENEMY_MATERIAL_PATH = '@project/assets/materials/enemy.material.json';

const ENEMY_JSON_PATHS = [
  '@project/assets/characters/config/fps-enemy.animconfig.json',
  '@engine/assets/animation-profiles/sandbox.skeleton-profile.json',
  '@engine/assets/animation-profiles/rigodotify.skeleton-profile.json',
  '@project/assets/ai/enemy-behavior.json',
] as const;

interface WarmupStep {
  label: string;
  run: () => Promise<void>;
}

function uniquePaths(paths: string[]): string[] {
  return [...new Set(paths.filter((p) => p.length > 0))];
}

/**
 * Warm prefab JSON, the mannequin and its material, combat clips, animconfig,
 * skeleton profiles, and BT JSON.
 * @param prefabPaths Enemy prefab paths from scene spawn points (falls back to default).
 */
export async function warmEnemyAssets(
  prefabPaths: string[] = [],
  onProgress?: WarmupProgressCallback,
): Promise<void> {
  const prefabs = uniquePaths(
    prefabPaths.length > 0 ? prefabPaths : [DEFAULT_ENEMY_PREFAB],
  );

  const steps: WarmupStep[] = [
    ...prefabs.map((path) => ({
      label: 'Loading enemy prefab…',
      run: async () => {
        await ENGINE.PrefabManager.getOrLoadPrefabData(path);
      },
    })),
    ...ENEMY_MODEL_PATHS.map((path) => ({
      label: 'Loading character models…',
      run: async () => {
        await ENGINE.resourceManager.loadModel(ENGINE.AssetPath.fromString(path));
      },
    })),
    {
      label: 'Loading character models…',
      run: async () => {
        await ENGINE.resourceManager.loadMaterial(ENGINE.AssetPath.fromString(ENEMY_MATERIAL_PATH));
      },
    },
    ...ENEMY_JSON_PATHS.map((path) => ({
      label: 'Loading animations & AI…',
      run: async () => {
        const assetPath = ENGINE.AssetPath.fromString(path);
        if (ENGINE.isAnimationConfigResourcePath(path)) {
          await ENGINE.resourceManager.loadResource(assetPath);
        } else {
          await ENGINE.resourceManager.loadJsonObject(assetPath);
        }
      },
    })),
  ];

  const total = steps.length;
  onProgress?.(0, total, 'Preparing…');

  let done = 0;
  for (const step of steps) {
    try {
      await step.run();
    } catch (err) {
      console.warn('[enemy-asset-warmup] Step failed:', step.label, err);
    }
    done++;
    onProgress?.(done, total, step.label);
  }

  try {
    await ENGINE.resourceManager.waitForResources(
      ENGINE.ResourceType.Model
      | ENGINE.ResourceType.JsonObject
      | ENGINE.ResourceType.Resource,
    );
  } catch (err) {
    console.warn('[enemy-asset-warmup] waitForResources failed:', err);
  }

  onProgress?.(total, total, 'Ready');
}
