import * as ENGINE from '@gnsx/genesys.js';

import { Demo } from '../../launcher/demo-metadata.js';

import { createVRScene } from './scene.js';

// ============================================================================
// VR DEMO GAME
// ============================================================================

/**
 * Main VR Demo Game showcasing the unified attachment system
 */
@Demo({ name: 'VR Demo', color: '#E91E63' })
export class VRDemoGame extends ENGINE.BaseGameLoop {

  constructor(container: HTMLElement) {
    super(container, {
      xrEnabled: true,
      vrSessionOptions: {
        optionalFeatures: ['hand-tracking', 'local-floor'],
        requiredFeatures: []
      }
    });
  }

  protected override async preStart(): Promise<void> {
    // Disable tone mapping for VR
    this.world.postProcessManager.disablePasses(ENGINE.PostProcessPass.ToneMapping);

    // Create basic lighting
    ENGINE.GameBuilder.createDefaultLighting(this.world);

    // Create VR pawn
    const vrPawn = ENGINE.VRPawn.create({
      controllerOptions: {
        rayVisualizationEnabled: true,
        maxRayDistance: 10
      },
      snapTurnAngle: 25,
      maxTeleportDistance: 15
    });

    this.world.add(vrPawn);

    // Create player controller
    const controller = ENGINE.DefaultPlayerController.create();
    controller.possess(vrPawn);
    this.world.add(controller);
    // Add VR pawn nodes (two-hand grab + snap turn + interact + teleport)
    vrPawn.add(ENGINE.VRGrabNode.create({}));
    vrPawn.add(ENGINE.VRSnapTurnNode.create({ angleDeg: vrPawn.getSnapTurnAngleDegrees() }));
    vrPawn.add(ENGINE.VRInteractNode.create({ button: ENGINE.XRButton.Trigger }));
    // Interact is handled by VRInteractableNode on nodes; no separate pawn node needed.
    vrPawn.add(ENGINE.VRTeleportNode.create({ maxDistance: 15 }));



    // Create skybox for immersion
    ENGINE.GameBuilder.createDefaultEnvironment(this.world);

    // Create the interactive VR scene
    createVRScene(this.world);
  }

  protected override postStart(): void {
    // BaseGameLoop will automatically call createVRButton() after this with hand tracking support
  }
}
