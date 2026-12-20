import * as ENGINE from '@gnsx/genesys.js';

/**
 * Gets content type based on file extension
 */
export function getContentType(fileName: string): string | undefined {
  const dot = fileName.lastIndexOf('.');
  const ext = dot > 0 ? fileName.slice(dot).toLowerCase() : '';
  const contentTypes: Record<string, string> = {
    '.json': 'application/json',
    '.js': 'application/javascript',
    '.ts': 'application/typescript',
    '.html': 'text/html',
    '.css': 'text/css',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.glb': 'model/gltf-binary',
    '.gltf': 'model/gltf+json',
    '.wav': 'audio/wav',
    '.mp3': 'audio/mpeg',
    '.ogg': 'audio/ogg',
    '.flac': 'audio/flac',
    '.aac': 'audio/aac',
    '.m4a': 'audio/mp4',
    '.aif': 'audio/aiff',
    '.aiff': 'audio/aiff',
    [ENGINE.SCENE_NAME_EXT]: 'application/json',
    [ENGINE.GAME_PROJECT_FILE_EXT]: 'application/json'
  };

  return contentTypes[ext];
}
