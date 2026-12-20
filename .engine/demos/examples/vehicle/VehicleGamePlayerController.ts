import * as ENGINE from '@gnsx/genesys.js';

import { BaseVehicle } from './base-vehicle.js';
import { VehicleGamePlayer } from './player.js';

/**
 * VehicleGamePlayerController - DefaultPlayerController plus the demo's enter/exit-vehicle
 * (E) and flip-vehicle (F) keys, which apply differently depending on whether a
 * VehicleGamePlayer or a BaseVehicle is currently possessed.
 */
@ENGINE.GameClass()
export class VehicleGamePlayerController extends ENGINE.DefaultPlayerController {
  public override handleKeyDown(e: KeyboardEvent): boolean {
    const key = e.key.toLowerCase();

    if (key === 'e') {
      if (this.pawn instanceof VehicleGamePlayer) {
        this.pawn.tryEnterVehicle();
        return true;
      }
      if (this.pawn instanceof BaseVehicle) {
        this.pawn.exitVehicle();
        return true;
      }
    } else if (key === 'f' && this.pawn instanceof BaseVehicle) {
      this.pawn.flipVehicle();
      return true;
    }

    return super.handleKeyDown(e);
  }
}
