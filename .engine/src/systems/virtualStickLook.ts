/**
 * Turns a virtual look stick's finger offset into yaw and pitch look rates.
 *
 * @remarks
 * Used by `DefaultPlayerController` and `GSSPlayerController`, each with its own `inputSettings`. The offset is
 * measured from where the touch started, in CSS pixels. A radial dead zone swallows the wobble of a resting thumb,
 * the travel past it is eased in (`t ** curve`) so small movements stay small, and the rate stops growing at
 * `joystickLookRadius`. Pitch is scaled down from yaw by `joystickLookPitchScale`.
 *
 * @module
 */

/** The look-stick fields of a player controller's `inputSettings`. */
export interface VirtualStickLookSettings {
  /** Yaw rate per pixel of stick radius at full deflection; the full-deflection rate is this times the radius. */
  joystickLookSensitivity: number;
  /** Pitch rate as a fraction of the yaw rate. */
  joystickLookPitchScale: number;
  /** Offset in pixels below which the stick does not look. */
  joystickLookDeadZone: number;
  /** Offset in pixels at which the look rate is full. Farther travel does not turn faster. */
  joystickLookRadius: number;
  /** Ease-in exponent applied to the travel between the dead zone and the radius; 1 is linear. */
  joystickLookCurve: number;
}

/** Yaw (`right`, + is right) and pitch (`up`, + is up) look rates. */
export interface VirtualStickLook {
  right: number;
  up: number;
}

/**
 * Look rates for a stick offset (`dx` right, `dy` down the screen, in pixels from the touch start).
 *
 * @returns Rates a controller passes on as non-absolute look input, so the pawn scales them by frame time.
 */
export function shapeVirtualStickLook(dx: number, dy: number, settings: VirtualStickLookSettings): VirtualStickLook {
  const length = Math.hypot(dx, dy);
  const deadZone = Math.max(0, settings.joystickLookDeadZone);
  if (!Number.isFinite(length) || length <= deadZone) return { right: 0, up: 0 };

  const radius = settings.joystickLookRadius;
  const span = radius - deadZone;
  const travel = span > 0 ? Math.min(1, (length - deadZone) / span) : 1;
  const rate = Math.pow(travel, settings.joystickLookCurve) * settings.joystickLookSensitivity * Math.max(radius, 0);
  return {
    right: (dx / length) * rate,
    up: (-dy / length) * rate * settings.joystickLookPitchScale,
  };
}
