/**
 * Entry point for avatar pack tooling, published as `@gnsx/genesys.js/avatar-pack-tools`.
 *
 * The unpublished packer (`@gnsx/avatar-pack-tools`) builds GAVPK packs out of the engine
 * package, so it cannot use the `@gnsx/genesys.js/internal` alias. It reads the helpers below
 * from here; everything else it needs is already on the root entry.
 *
 * These helpers are build-time tooling, not game API. The engine API compatibility check covers
 * only the root entry, so this subpath may change without a major version.
 *
 * @module
 */

export { resolveBoneRole } from './animation/AnimationRetargeting.js';
export { isAvatarSocketName } from './avatar/AvatarBodyPart.js';
export {
  isAvatarPackCompatibleWithLayout,
  isAvatarPackCompatibleWithProfile,
  listDeclaredSurfaceNames,
  normalizeAvatarSurfaceName,
  resolveAvatarPackClip,
  resolveAvatarPackItem,
  resolveAvatarPackPart,
  resolveAvatarPackSkin,
} from './avatar/pack/AvatarPackArchive.js';
export {
  formatAvatarLayout,
  officialAvatarRigName,
  resolveAvatarLayoutRef,
  resolveAvatarRigId,
  SANDBOX_PROFILE_ID,
} from './avatar/pack/avatarPackIdentity.js';
export { uniqueAvatarPackEntryName } from './avatar/pack/avatarPackMaterialEmbed.js';
export { decodeGavpkContainer, encodeGavpkContainer } from './avatar/pack/GavpkContainer.js';
