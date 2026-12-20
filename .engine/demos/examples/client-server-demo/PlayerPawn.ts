import * as ENGINE from '@gnsx/genesys.js';

import { isInteractable } from './IInteractable.js';


@ENGINE.GameClass()
export class PlayerPawn extends ENGINE.CharacterPawn {
  private interactionRange: number = 3.0;

  /** Called by PlayerPawnController when the interaction key (E) is pressed. */
  public tryInteract(): void {
    const world = this.getWorld();
    if (!world) return;

    const myPosition = this.getWorldPosition();

    // Find nearby interactive objects
    const allNodes = world.getNodes(ENGINE.SceneNode);
    for (const node of allNodes) {
      const distance = myPosition.distanceTo(node.getWorldPosition());

      if (distance <= this.interactionRange) {
        // Check if it implements IInteractable interface
        if (isInteractable(node)) {
          console.log(`[PlayerPawn] Interacting with ${node.constructor.name} at distance ${distance.toFixed(2)}`);
          // Call server RPC on this pawn to interact with the node on the server
          this.serverInteractWithNode(node.uuid);
          return; // Only interact with one object at a time
        }
      }
    }
  }

  @ENGINE.ServerRPC({ reliable: true })
  private serverInteractWithNode(nodeUuid: string): void {
    // This runs on the server
    const world = this.getWorld();
    if (!world) return;

    const targetNode = world.getNodeByUuid(nodeUuid);
    if (!targetNode) {
      console.warn(`[PlayerPawn] Server: Node ${nodeUuid} not found`);
      return;
    }

    // Verify distance on server (anti-cheat)
    const distance = this.getWorldPosition().distanceTo(targetNode.getWorldPosition());
    if (distance > this.interactionRange) {
      console.warn(`[PlayerPawn] Server: Node ${nodeUuid} too far away (${distance.toFixed(2)} > ${this.interactionRange})`);
      return;
    }

    // Call interact on the server (IInteractable interface)
    if (isInteractable(targetNode)) {
      console.log(`[PlayerPawn] Server: Interacting with ${targetNode.constructor.name}`);
      targetNode.interact();
    }
  }
}

// Demos are not scanned by the property metadata generator, so the RPC parameter metadata is written by hand.
ENGINE.registerGeneratedRpcMetadata(PlayerPawn, 'serverInteractWithNode', [{ netType: 'string' }]);
