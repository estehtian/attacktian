/**
 * Handler for a motion controller (non-hand input source) created by `VRInputDevice`: adds the target-ray and grip
 * groups to the world and shows the controller model from `XRControllerModelFactory` on the grip.
 *
 * @see VRHandHandler - handler for hand-tracking input sources.
 *
 * @module
 */

import { XRControllerModelFactory } from 'three/addons/webxr/XRControllerModelFactory.js';

import { logger } from '../utils/Logger.js';

import { VRDeviceHandler } from './VRDeviceHandler.js';

import type { World } from '../game/World.js';
import type * as THREE from 'three';

/**
 * Handler for a motion controller (non-hand input source) created by `VRInputDevice`: adds the target-ray and grip
 * groups to the world and shows the controller model from `XRControllerModelFactory` on the grip.
 *
 * @internal @derived
 */
export class VRControllerHandler extends VRDeviceHandler {
  private controllerModelFactory: XRControllerModelFactory;
  private controllerModel: THREE.Object3D | null = null;

  constructor(
    inputSource: XRInputSource,
    renderer: THREE.WebGLRenderer,
    world: World,
    controllerIndex: number
  ) {
    super(inputSource, renderer, world, controllerIndex);
    this.controllerModelFactory = new XRControllerModelFactory();
    this.createVisualModel();
  }


  public getTargetRayGroup(): THREE.Group | null {
    if (!this.renderer?.xr.isPresenting) {
      return null;
    }
    return this.renderer.xr.getController(this.controllerIndex);
  }

  public getGripGroup(): THREE.Group | null {
    if (!this.renderer?.xr.isPresenting) {
      return null;
    }
    return this.renderer.xr.getControllerGrip(this.controllerIndex);
  }

  public createVisualModel(): void {
    if (!this.renderer) {
      return;
    }

    // Add controller groups to scene (important for ray visualization!)
    const controller = this.renderer.xr.getController(this.controllerIndex);
    const controllerGrip = this.renderer.xr.getControllerGrip(this.controllerIndex);

    controller.setTransient(true);
    controllerGrip.setTransient(true);
    this.world.add(controller);
    this.world.add(controllerGrip);

    // Create controller model
    this.controllerModel = this.controllerModelFactory.createControllerModel(controllerGrip);
    controllerGrip.add(this.controllerModel);

    logger.log(`[VRControllerHandler] Created controller model for ${this.getHandedness()} hand`);
  }

  /** Get the controller model for visibility control */
  public getControllerModel(): THREE.Object3D | null {
    return this.controllerModel;
  }

  /** Set controller model visibility */
  public setControllerVisible(visible: boolean): void {
    if (this.controllerModel) {
      this.controllerModel.visible = visible;
    }
  }

  /** @gotcha Removes only the controller model; the target-ray and grip groups stay in the world. */
  public dispose(): void {
    if (this.controllerModel && this.controllerModel.parent) {
      this.controllerModel.parent.remove(this.controllerModel);
      this.controllerModel = null;
    }

    logger.log(`[VRControllerHandler] Disposed controller model for ${this.getHandedness()} hand`);
  }
}
