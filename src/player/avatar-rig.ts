/**
 * Helpers for working against the rig of the default avatar look.
 *
 * The default look (the editor's `avatar-base`, or the stock mannequin outside the editor)
 * is built on the Sandbox rig (`pelvis`, `spine_01`, `hand_r`, …). Game code resolves bones
 * by semantic role through that skeleton profile instead of hardcoding names.
 *
 * Also the right-hand weapon socket on a composed avatar body, shared by enemy bots and
 * other players' pawns seen online. First-person weapons hang off the camera instead.
 */

import * as ENGINE from '@gnsx/genesys.js';
import * as THREE from 'three';

/** Skeleton profile of the default avatar rig (Sandbox). Ships in the published engine package. */
export const DEFAULT_AVATAR_SKELETON_PROFILE =
  '@engine/assets/animation-profiles/sandbox.skeleton-profile.json';

interface SkeletonProfileJson {
  boneToRole?: Record<string, string>;
}

let roleToBonePromise: Promise<Map<string, string>> | null = null;

/**
 * Role → bone name map of {@link DEFAULT_AVATAR_SKELETON_PROFILE}. Cached once loaded;
 * a failed load is not cached, so the next caller retries.
 */
export function loadDefaultRigRoleMap(): Promise<Map<string, string>> {
  roleToBonePromise ??= (async () => {
    const profile = (await ENGINE.resourceManager.loadJsonObject(
      ENGINE.AssetPath.fromString(DEFAULT_AVATAR_SKELETON_PROFILE),
    )) as SkeletonProfileJson | null;
    if (!profile?.boneToRole) {
      throw new Error('Default avatar skeleton profile (Sandbox) failed to load');
    }
    const map = new Map<string, string>();
    for (const [bone, role] of Object.entries(profile.boneToRole)) {
      map.set(role, bone);
    }
    return map;
  })();
  const pending = roleToBonePromise;
  pending.catch(() => {
    if (roleToBonePromise === pending) roleToBonePromise = null;
  });
  return pending;
}

/**
 * Bone name for `role` on the default avatar rig, or null when the profile lacks it
 * or the mesh has no such bone.
 */
export async function resolveBoneForRole(
  mesh: ENGINE.ModelMeshNode,
  role: string,
): Promise<string | null> {
  const bone = (await loadDefaultRigRoleMap()).get(role);
  if (!bone) return null;
  return mesh.getAvailableBones().includes(bone) ? bone : null;
}

/**
 * The composed part that owns the shared skeleton (what the animation state machine binds to),
 * or null while nothing has composed.
 */
export function getComposedHostMesh(
  appearance: ENGINE.AvatarAppearanceNode,
): ENGINE.ModelMeshNode | null {
  const handle = appearance.getComposedHandle();
  if (!handle?.hostPart) return null;
  return handle.partNodes.get(handle.hostPart) ?? null;
}

// ── Weapon hand socket ──────────────────────────────────────────────────────────

const WEAPON_SOCKET_NAME = 'Weapon';
const WEAPON_SOCKET_ROLE = 'RightHand';
const WEAPON_SOCKET_OFFSET_LOCATION = new THREE.Vector3(0.02, -0.03, 0.0);
const WEAPON_SOCKET_OFFSET_ROTATION = new THREE.Euler(0, 0, THREE.MathUtils.degToRad(5));

/**
 * Add (once) the rifle-grip socket on the body's right-hand bone, resolved by role,
 * so a weapon parented to it tracks the animated skeleton. Null when the rig has no
 * RightHand bone.
 */
export async function ensureWeaponHandSocket(body: ENGINE.ModelMeshNode): Promise<THREE.Object3D | null> {
  const existing = body.getSocket(WEAPON_SOCKET_NAME);
  if (existing) return existing;

  const boneName = await resolveBoneForRole(body, WEAPON_SOCKET_ROLE);
  if (!boneName) return null;

  if (!body.sockets.some((s) => s.name === WEAPON_SOCKET_NAME)) {
    // Mild bone-local nudge — keep rotation near identity so it doesn't compound
    // with DefaultWeaponNode.applyHandSocketGrip().
    body.sockets = [
      ...body.sockets,
      {
        name: WEAPON_SOCKET_NAME,
        boneName,
        offsetLocation: WEAPON_SOCKET_OFFSET_LOCATION.clone(),
        offsetRotation: WEAPON_SOCKET_OFFSET_ROTATION.clone(),
        offsetScale: new THREE.Vector3(1, 1, 1),
      },
    ];
  }
  rebuildSocketsKeepingAttachments(body);
  return body.getSocket(WEAPON_SOCKET_NAME);
}

/**
 * `rebuildSockets()` replaces every socket object, and whatever hangs off one goes with it: the
 * look's accessories (hair, hats) sit on the body's `Hat` socket. Move them onto the new sockets.
 */
function rebuildSocketsKeepingAttachments(body: ENGINE.ModelMeshNode): void {
  const attached = new Map<string, THREE.Object3D[]>();
  for (const name of body.getSocketNames()) {
    const children = body.getSocket(name)?.children;
    if (children && children.length > 0) attached.set(name, [...children]);
  }
  body.rebuildSockets();
  for (const [name, children] of attached) {
    const socket = body.getSocket(name);
    if (!socket) continue;
    for (const child of children) socket.add(child);
  }
}
