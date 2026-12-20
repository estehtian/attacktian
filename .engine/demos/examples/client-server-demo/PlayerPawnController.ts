import * as ENGINE from '@gnsx/genesys.js';

import { PlayerPawn } from './PlayerPawn.js';

/**
 * PlayerPawnController - DefaultPlayerController plus the demo's bespoke, RPC-driven
 * interact key (E), which is independent from the engine's GameplayPawn/InteractionNode.
 */
@ENGINE.GameClass()
export class PlayerPawnController extends ENGINE.DefaultPlayerController {
  public override handleKeyDown(e: KeyboardEvent): boolean {
    if (e.key.toLowerCase() === 'e' && this.pawn instanceof PlayerPawn) {
      this.pawn.tryInteract();
      return true;
    }

    return super.handleKeyDown(e);
  }
}
