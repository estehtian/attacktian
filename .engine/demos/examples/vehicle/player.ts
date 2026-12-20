import * as ENGINE from '@gnsx/genesys.js';

import { BaseVehicle } from './base-vehicle.js';

@ENGINE.GameClass()
export class VehicleGamePlayer extends ENGINE.CharacterPawn {

  /** Called by VehicleGamePlayerController when the enter key (E) is pressed. */
  public tryEnterVehicle(): void {
    // Find nearby vehicles that can be entered
    const vehicles = this.getWorld()!.getNodes(BaseVehicle);

    for (const vehicle of vehicles) {
      if (vehicle.canBeEntered() && vehicle.getNearbyPlayer() === this) {
        this.enterVehicle(vehicle);
        break;
      }
    }
  }

  protected enterVehicle(vehicle: BaseVehicle): void {
    // Get the current player controller
    const controller = this.getController();

    if (controller) {
      // Set this player as the entered player in the vehicle
      vehicle.setEnteredPlayer(this);

      // Unpossess current pawn and possess the vehicle
      controller.unpossess();
      controller.possess(vehicle);

      // Hide the player character
      this.visible = false;
      vehicle.onPlayerEntered();
    }
  }
}
