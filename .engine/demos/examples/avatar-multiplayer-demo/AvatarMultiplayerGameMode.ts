/**
 * Game mode for the avatar multiplayer demo: every player node comes from the scene's
 * {@link ENGINE.PlayerSpawner} so remote players materialize, and each peer composes the looks
 * locally from the replicated `AvatarAppearanceNode.avatarId`.
 *
 * @remarks
 * The spawner plumbing lives in the base `GameMode`, which routes controller, pawn, `PlayerInfo`
 * and `GameSessionInfo` through the scene spawner whenever the world is not standalone. All this
 * demo has to opt into is an `AvatarCharacterPawn`: the spawner builds its pawns through
 * `pawnFactory`, and that pawn copies `PlayerInfo.avatarId` onto its appearance node when possessed.
 */

import * as ENGINE from '@gnsx/genesys.js';

// The engine defaults to the stock mannequin. The demo plays the dev-only avatar-base look, and
// the server needs the same catalogue as the clients to accept the id a client joins with.
ENGINE.setAvatarService(new ENGINE.MockAvatarService());

@ENGINE.GameClass()
export class AvatarMultiplayerGameMode extends ENGINE.GameMode {
  public override initialize(options?: ENGINE.GameModeOptions): void {
    super.initialize({
      ...options,
      pawnFactory: async () => ENGINE.AvatarCharacterPawn.create(),
    });
  }
}
