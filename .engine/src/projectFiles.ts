/**
 * Project file helpers for SDK tools. Import the leaf modules directly so a
 * verification worker can read a project without registering the game runtime.
 */
export {
  ASSETS_FOLDER,
  DEFAULT_SCENE_KEY,
  ENGINE_VERSION_KEY,
  GAME_PROJECT_FILE_EXT,
  SCENE_NAME_EXT,
} from './const.js';
export { parseJson } from './utils/Utils.js';
