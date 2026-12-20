/**
 * Keyboard, mouse, gamepad, touch and virtual-joystick input hub owned by `World` (its `inputManager` field). It turns
 * DOM and gamepad events into calls on registered `IInputHandler`s and tracks held keys, buttons and pointer lock.
 *
 * @gotcha Events are dropped unless input is enabled and the owning `World` is playing; only the console toggle key
 * and touch cancel get through.
 * @gotcha `World` creates it with `attachListeners` false, so no DOM listeners exist until `setListenersEnabled` is
 * called with true (the world's session binding does this).
 * @see BaseInputHandler - subclass it to implement only the callbacks you need.
 *
 * @remarks
 * Handlers run in descending priority (ties keep registration order) and the first one that returns true consumes the
 * event. Typing in a text field (see `isEditableKeyboardTarget`) does not drive gameplay keys. Virtual joysticks are
 * created asynchronously in `beginPlay`, and only on mobile browsers unless `virtualJoystickOptions` enables them.
 * `hideVirtualJoystick` and `showVirtualJoystick` work before the sticks exist and last across replays.
 *
 * @module
 */

import * as THREE from 'three';

import { hasDom } from '../utils/BrowserEnvironment.js';
import { Delegate } from '../utils/Delegate.js';
import { isEditableKeyboardTarget } from '../utils/isEditableKeyboardTarget.js';
import { logger } from '../utils/Logger.js';
import { isDebugTouchInputEnabled, isMobileBrowser, isNode } from '../utils/Utils.js';

import { ObjectTracker } from './ObjectTracker.js';

import type { World } from '../game/World.js';
import type nipplejs from 'nipplejs';

/** The part of the nipplejs module the input manager uses. */
type NippleModule = { create(options: nipplejs.JoystickManagerOptions): nipplejs.JoystickManager };


/** @public @derived reachable */
export type KeyboardEventDelegate = Delegate<[KeyboardEvent], boolean>;
/** @public @derived reachable */
export type MouseEventDelegate = Delegate<[MouseButton, MouseEvent], boolean>;
/** @public @derived reachable */
export type GamepadEventDelegate = Delegate<[Gamepad], void>;
/** @public @derived reachable */
export type GamepadButtonEventDelegate = Delegate<[number, GamepadButton, number], boolean>;
/** @public @derived reachable */
export type GamepadAxisEventDelegate = Delegate<[number, GamepadAxis, number], boolean>;
/** @public @derived reachable */
export type SwipeEventDelegate = Delegate<[SwipeData], boolean>;
/** @public @derived reachable */
export type TapEventDelegate = Delegate<[TapData], boolean>;

/**
 * Enum for mouse buttons
 *
 * @public @derived reachable
 */
export enum MouseButton {
  Left = 0,
  Middle = 1,
  Right = 2,
}

/** @public @derived reachable */
export enum VirtualJoystickIndex {
  Left = 0,
  Right = 1,
}

/**
 * Virtual joystick input data from nipplejs
 *
 * @public @derived reachable
 */
export interface VirtualJoystickData {
  /** The type of joystick event */
  type: 'start' | 'move' | 'end';
  /** Joystick position */
  position: THREE.Vector2;
}

/**
 * Swipe direction enum
 *
 * @public @derived reachable
 */
export enum SwipeDirection {
  Up = 'up',
  Down = 'down',
  Left = 'left',
  Right = 'right',
}

/**
 * Swipe gesture data
 *
 * @public @derived reachable
 */
export interface SwipeData {
  /** The direction of the swipe */
  direction: SwipeDirection;
  /** The starting position of the swipe in screen coordinates */
  startPosition: THREE.Vector2;
  /** The ending position of the swipe in screen coordinates */
  endPosition: THREE.Vector2;
  /** The distance of the swipe in pixels */
  distance: number;
  /** The duration of the swipe in milliseconds */
  duration: number;
  /** The velocity of the swipe in pixels per second */
  velocity: number;
  /** The underlying touch event */
  event: TouchEvent;
}

/**
 * Tap gesture data
 *
 * @public @derived reachable
 */
export interface TapData {
  /** The position of the tap in screen coordinates */
  position: THREE.Vector2;
  /** The position of the tap in NDC (Normalized Device Coordinates) */
  normalizedPosition: THREE.Vector2;
  /** The underlying touch event */
  event: TouchEvent;
}

/**
 * Interface for handling input events in the engine
 *
 * @public @derived reachable
 */
export interface IInputHandler {
  handleKeyDown(e: KeyboardEvent): boolean
  handleKeyUp(e: KeyboardEvent): boolean
  handleMouseDown(button: MouseButton, e: MouseEvent): boolean
  handleMouseUp(button: MouseButton, e: MouseEvent): boolean
  handleMouseMove(e: MouseEvent): boolean
  handleMouseClick(button: MouseButton, e: MouseEvent): boolean
  handleGamepadButtonDown?(gamepadIndex: number, buttonIndex: GamepadButton, value: number): boolean
  handleGamepadButtonUp?(gamepadIndex: number, buttonIndex: GamepadButton): boolean
  handleGamepadAxisChange?(gamepadIndex: number, axisIndex: GamepadAxis, value: number): boolean
  handleVirtualJoystick?(index: VirtualJoystickIndex, joystickData: VirtualJoystickData): boolean
  handleSwipe?(swipeData: SwipeData): boolean
  handleTap?(tapData: TapData): boolean
  handleMouseWheel?(e: WheelEvent): boolean
  /**
     * Raw touch hooks on the renderer element (optional). Return true to consume: later handlers
     * are skipped and, for `touchmove`, the browser default (page scroll/zoom) is prevented.
     * Swipe and tap detection still run. Fingers that started on a virtual joystick zone are not in
     * `e.targetTouches`, so handlers should read that list to ignore them.
     */
  handleTouchStart?(e: TouchEvent): boolean
  handleTouchMove?(e: TouchEvent): boolean
  /** Called for both `touchend` and `touchcancel`. */
  handleTouchEnd?(e: TouchEvent): boolean
  setInputManager(manager: InputManager | null): void
}

/**
 * Enumeration for standard gamepad buttons
 *
 * @public @derived reachable
 */
export enum GamepadButton {
  FaceBottom = 0,    // Usually A on Xbox, X on PlayStation
  FaceRight = 1,     // Usually B on Xbox, Circle on PlayStation
  FaceLeft = 2,      // Usually X on Xbox, Square on PlayStation
  FaceTop = 3,       // Usually Y on Xbox, Triangle on PlayStation
  LeftBumper = 4,
  RightBumper = 5,
  LeftTrigger = 6,
  RightTrigger = 7,
  Select = 8,
  Start = 9,
  LeftStick = 10,
  RightStick = 11,
  DpadUp = 12,
  DpadDown = 13,
  DpadLeft = 14,
  DpadRight = 15
}

/**
 * Enumeration for standard gamepad axes
 *
 * @public @derived reachable
 */
export enum GamepadAxis {
  LeftStickX = 0,
  LeftStickY = 1,
  RightStickX = 2,
  RightStickY = 3
}

/**
 * Virtual joystick behavioral mode (nipplejs).
 *
 * @public @derived reachable
 */
export type VirtualJoystickMode = 'static' | 'dynamic' | 'semi';

/**
 * CSS box placement for a virtual joystick touch zone.
 *
 * @public @derived reachable
 */
export interface VirtualJoystickZoneOptions {
  top?: number | string;
  right?: number | string;
  bottom?: number | string;
  left?: number | string;
  width?: number | string;
  height?: number | string;
}

/**
 * Preset position for a static-mode virtual joystick within its zone.
 *
 * @public @derived reachable
 */
export interface VirtualJoystickPositionOptions {
  top?: number | string;
  right?: number | string;
  bottom?: number | string;
  left?: number | string;
}

/**
 * Per-stick virtual joystick configuration.
 *
 * @public @derived reachable
 */
export interface VirtualJoystickStickOptions {
  /** Size of the joystick in pixels */
  size?: number;
  /** Opacity of the joystick at rest (0.0 to 1.0) */
  opacity?: number;
  /** Color of the joystick */
  color?: string;
  /** Behavioral mode for the joystick */
  mode?: VirtualJoystickMode;
  /** Fade animation duration in milliseconds */
  fadeTime?: number;
  /** Directional threshold before triggering events */
  threshold?: number;
  /** Catch distance for semi-mode joystick recycling */
  catchDistance?: number;
  /** Touch zone geometry within the game container */
  zone?: VirtualJoystickZoneOptions;
  /** Center position for static mode within the zone */
  position?: VirtualJoystickPositionOptions;
}

/**
 * Virtual joystick configuration shared across sticks and startup wiring.
 *
 * @public @derived reachable
 */
export interface VirtualJoystickOptions {
  /** Size of the joystick in pixels */
  size?: number;
  /** Opacity of the joystick at rest (0.0 to 1.0) */
  opacity?: number;
  /** Color of the joystick */
  color?: string;
  /** Default behavioral mode for sticks without a per-stick override */
  mode?: VirtualJoystickMode;
  /** Fade animation duration in milliseconds */
  fadeTime?: number;
  /** Directional threshold before triggering events */
  threshold?: number;
  /** Catch distance for semi-mode joystick recycling */
  catchDistance?: number;
  /**
   * When to create virtual joysticks.
   * `auto` (default): mobile browsers, and desktop pages opened with `?debugTouchInput=1` (Mobile Preview sets it).
   */
  enabled?: 'auto' | boolean;
  /** Left stick overrides; `false` disables the left stick */
  left?: VirtualJoystickStickOptions | false;
  /** Right stick overrides; `false` disables the right stick */
  right?: VirtualJoystickStickOptions | false;
}

interface ResolvedVirtualJoystickStickOptions {
  size: number;
  opacity: number;
  color: string;
  mode: VirtualJoystickMode;
  fadeTime: number;
  threshold: number;
  catchDistance: number;
  zone: VirtualJoystickZoneOptions;
  position: VirtualJoystickPositionOptions;
}

const DEFAULT_VIRTUAL_JOYSTICK_SHARED = {
  size: 120,
  opacity: 0.7,
  color: 'white',
  mode: 'static' as VirtualJoystickMode,
  fadeTime: 250,
  threshold: 0.1,
  catchDistance: 200,
};

function toCssLength(value: number | string): string {
  return typeof value === 'number' ? `${value}px` : value;
}

function applyVirtualJoystickZoneStyles(
  element: HTMLElement,
  zone: VirtualJoystickZoneOptions,
): void {
  element.style.position = 'absolute';
  if (zone.top !== undefined) {
    element.style.top = toCssLength(zone.top);
  }
  if (zone.right !== undefined) {
    element.style.right = toCssLength(zone.right);
  }
  if (zone.bottom !== undefined) {
    element.style.bottom = toCssLength(zone.bottom);
  }
  if (zone.left !== undefined) {
    element.style.left = toCssLength(zone.left);
  }
  if (zone.width !== undefined) {
    element.style.width = toCssLength(zone.width);
  }
  if (zone.height !== undefined) {
    element.style.height = toCssLength(zone.height);
  }
  element.style.pointerEvents = 'auto';
}

function resolveVirtualJoystickEnabled(options?: VirtualJoystickOptions): 'auto' | boolean {
  return options?.enabled ?? 'auto';
}

function getDefaultVirtualJoystickZone(
  index: VirtualJoystickIndex,
  zoneSize: number,
): VirtualJoystickZoneOptions {
  if (index === VirtualJoystickIndex.Left) {
    return { left: 20, bottom: 20, width: zoneSize, height: zoneSize };
  }
  return { right: 20, bottom: 20, width: zoneSize, height: zoneSize };
}

function zoneIsFullyAnchored(zone: VirtualJoystickZoneOptions): boolean {
  const horizontal = zone.left !== undefined && zone.right !== undefined;
  const vertical = zone.top !== undefined && zone.bottom !== undefined;
  return horizontal || vertical;
}

function mergeVirtualJoystickZone(
  defaultZone: VirtualJoystickZoneOptions,
  customZone?: VirtualJoystickZoneOptions,
): VirtualJoystickZoneOptions {
  if (!customZone) {
    return { ...defaultZone };
  }

  const zone: VirtualJoystickZoneOptions = { ...customZone };
  const fullyAnchored = zoneIsFullyAnchored(zone);
  const keys: Array<keyof VirtualJoystickZoneOptions> = ['top', 'right', 'bottom', 'left', 'width', 'height'];

  for (const key of keys) {
    if (zone[key] !== undefined) {
      continue;
    }
    if (fullyAnchored && (key === 'width' || key === 'height')) {
      continue;
    }
    const defaultValue = defaultZone[key];
    if (defaultValue !== undefined) {
      zone[key] = defaultValue;
    }
  }

  return zone;
}

function mergeVirtualJoystickPosition(
  customPosition?: VirtualJoystickPositionOptions,
): VirtualJoystickPositionOptions {
  if (!customPosition) {
    return { left: '50%', bottom: '50%' };
  }
  return { ...customPosition };
}

function resolveVirtualJoystickStickOptions(
  index: VirtualJoystickIndex,
  options: VirtualJoystickOptions | undefined,
): ResolvedVirtualJoystickStickOptions | null {
  const stickKey = index === VirtualJoystickIndex.Left ? 'left' : 'right';
  const stickOverride = options?.[stickKey];
  if (stickOverride === false) {
    return null;
  }

  const shared = {
    ...DEFAULT_VIRTUAL_JOYSTICK_SHARED,
    ...(options
      ? (({ left: _left, right: _right, enabled: _enabled, ...rest }) => rest)(options)
      : {}),
  };

  const merged = {
    ...shared,
    ...stickOverride,
  };

  const zoneSize = merged.size * 1.5;

  return {
    size: merged.size,
    opacity: merged.opacity,
    color: merged.color,
    mode: merged.mode,
    fadeTime: merged.fadeTime,
    threshold: merged.threshold,
    catchDistance: merged.catchDistance,
    zone: mergeVirtualJoystickZone(
      getDefaultVirtualJoystickZone(index, zoneSize),
      stickOverride?.zone,
    ),
    position: mergeVirtualJoystickPosition(stickOverride?.position),
  };
}

function toNipplePosition(position: VirtualJoystickPositionOptions): {
  top?: string;
  right?: string;
  bottom?: string;
  left?: string;
} {
  const result: {
    top?: string;
    right?: string;
    bottom?: string;
    left?: string;
  } = {};
  if (position.top !== undefined) {
    result.top = toCssLength(position.top);
  }
  if (position.right !== undefined) {
    result.right = toCssLength(position.right);
  }
  if (position.bottom !== undefined) {
    result.bottom = toCssLength(position.bottom);
  }
  if (position.left !== undefined) {
    result.left = toCssLength(position.left);
  }
  return result;
}

/**
 * Configuration options for initializing an InputManager instance
 *
 * @public @derived reachable
 */
export interface InputManagerOptions {
  /** The DOM element that will receive mouse input events. Typically the renderer's DOM element. */
  rendererDomElement?: HTMLElement;

  /** The DOM element that will receive touch input events. Typically the game container. */
  gameContainer?: HTMLElement;

  /** The World instance that this input manager belongs to. Used to check play state before processing input events. */
  world: WeakRef<World>;

  /** Whether to enable gamepad support. Default: true */
  enableGamepad?: boolean;

  /** Configuration for the virtual joystick */
  virtualJoystickOptions?: VirtualJoystickOptions;

  /** Configuration for swipe gesture detection */
  swipeOptions?: {
    /** Minimum distance in pixels for a swipe to be recognized (default: 50) */
    minDistance?: number;
    /** Maximum duration in milliseconds for a swipe (default: 1000) */
    maxDuration?: number;
    /** Minimum velocity in pixels per second for a swipe (default: 100) */
    minVelocity?: number;
  };

  /** Configuration for tap gesture detection */
  tapOptions?: {
    /** Maximum duration in milliseconds for a tap (default: 300) */
    maxDuration?: number;
    /** Maximum movement in pixels for a tap (default: 10) */
    maxMovement?: number;
  };

  /**
     * When false, skip attaching window/document/canvas listeners until
     * {@link InputManager.setListenersEnabled} is called. Detached editor worlds use this
     * so they do not share the live session's input surface.
     */
  attachListeners?: boolean;
}

/**
 * Options for configuring pointer lock behavior
 *
 * @public @derived reachable
 */
export interface PointerLockOptions {
  /**
     * When true, uses raw/unadjusted movement values which can be useful for
     * first-person controls that need to ignore OS-level mouse acceleration
     * @default false
     */
  unadjustedMovement?: boolean;
}

/**
 * A release event for the synthetic key-up and mouse-up of `InputManager`. Outside a browser (headless worlds and
 * tests) the event class does not exist, so a plain object with the same fields stands in.
 */
function releaseEvent<T extends Event>(
  className: 'KeyboardEvent' | 'MouseEvent',
  type: string,
  init: KeyboardEventInit | MouseEventInit,
): T {
  const EventClass = (globalThis as Record<string, unknown>)[className] as (new (type: string, init: object) => T) | undefined;
  if (typeof EventClass === 'function') {
    return new EventClass(type, init);
  }
  return { type, repeat: false, target: null, preventDefault: () => {}, stopPropagation: () => {}, ...init } as unknown as T;
}

/**
 * Centralized input management system for handling keyboard, mouse, gamepad, and touch input.
 *
 * @public @derived reachable
 */

export class InputManager {
  private static readonly POINTER_LOCK_REACQUIRE_COOLDOWN_MS = 60;
  private static readonly POINTER_LOCK_IN_FLIGHT_TIMEOUT_MS = 2000;

  private keys: Set<string> = new Set();
  /** `KeyboardEvent.key` of each held code, so a synthetic release carries the same key. */
  private heldKeyNames: Map<string, string> = new Map();
  private mousePosition: THREE.Vector2 = new THREE.Vector2();
  private mouseButtons: Set<number> = new Set();
  private inputHandlers: IInputHandler[] = [];
  private readonly handlerPriorities = new WeakMap<IInputHandler, number>();
  private pointerLockOptions: PointerLockOptions | null = null;
  private pointerLockRequestPending: boolean = false;
  private pointerLockRequestInFlight: boolean = false;
  private pointerLockRequestInFlightSince: number = -Infinity;
  private pointerLockLastUnlockTimestamp: number = -Infinity;
  private pointerLockWasLockedLastCheck: boolean = false;
  /** Owners that need a visible cursor (e.g. an active orbit camera). Lock stays requested but is not acquired. */
  private pointerLockSuppressors: Set<object> = new Set();
  private inputEnabled: boolean = true;

  // Gamepad related properties
  private connectedGamepads: Map<number, Gamepad> = new Map();
  private previousButtonStates: Map<number, Map<number, boolean>> = new Map();
  private previousAxisValues: Map<number, Map<number, number>> = new Map();
  private gamepadDeadzone: number = 0.1;
  private isPollingGamepads: boolean = false;
  private gamepadRafId: number | null = null;
  private boundHandleGamepadConnected: (event: GamepadEvent) => void = () => {};
  private boundHandleGamepadDisconnected: (event: GamepadEvent) => void = () => {};


  public readonly onGamepadConnected: GamepadEventDelegate = new Delegate<[Gamepad], void>();
  public readonly onGamepadDisconnected: GamepadEventDelegate = new Delegate<[Gamepad], void>();

  // Touch related properties
  private virtualJoysticks: Map<VirtualJoystickIndex, nipplejs.JoystickManager> = new Map();
  /** Sticks whose `start` reached the handlers and whose `end` has not yet. */
  private activeJoysticks: Set<VirtualJoystickIndex> = new Set();
  private leftJoystickZone: HTMLElement | null = null;
  private rightJoystickZone: HTMLElement | null = null;
  /** Last show or hide request. Kept across endPlay and beginPlay, and applied to sticks created later. */
  private virtualJoystickVisible = true;
  /** Bumped on each teardown, so a stick setup still loading nipplejs knows it was cancelled. */
  private touchSetupGeneration = 0;

  // Gesture detection properties
  private touchStartPosition: THREE.Vector2 | null = null;
  private touchStartTime: number = 0;
  private touchMoved: boolean = false;

  // Gesture thresholds with defaults
  private swipeMinDistance: number = 50;
  private swipeMaxDuration: number = 1000;
  private swipeMinVelocity: number = 100;
  private tapMaxDuration: number = 300;
  private tapMaxMovement: number = 10;

  public readonly onSwipe: SwipeEventDelegate = new Delegate<[SwipeData], boolean>();
  public readonly onTap: TapEventDelegate = new Delegate<[TapData], boolean>();

  private abortController = new AbortController();
  private listenersEnabled = false;

  /**
   * Creates a new InputManager instance.
   * @param options - Required configuration including DOM element and World reference
   */
  constructor(readonly options: InputManagerOptions) {
    ObjectTracker.track(this);
    // Apply custom swipe options
    if (options.swipeOptions) {
      this.swipeMinDistance = options.swipeOptions.minDistance ?? this.swipeMinDistance;
      this.swipeMaxDuration = options.swipeOptions.maxDuration ?? this.swipeMaxDuration;
      this.swipeMinVelocity = options.swipeOptions.minVelocity ?? this.swipeMinVelocity;
    }

    // Apply custom tap options
    if (options.tapOptions) {
      this.tapMaxDuration = options.tapOptions.maxDuration ?? this.tapMaxDuration;
      this.tapMaxMovement = options.tapOptions.maxMovement ?? this.tapMaxMovement;
    }

    if (options.attachListeners !== false) {
      this.setListenersEnabled(true);
    }
  }

  /**
   * Attaches or detaches DOM listeners. Parked/detached worlds must disable listeners
   * so they do not share the live session's input surface.
   */
  public setListenersEnabled(enabled: boolean): void {
    if (enabled === this.listenersEnabled) {
      return;
    }
    if (!enabled) {
      this.abortController.abort();
      this.abortController = new AbortController();
      this.listenersEnabled = false;
      return;
    }
    this.listenersEnabled = true;
    this.setupEventListeners();
  }


  public beginPlay(): void {
    this.setupTouchInput();
  }

  public endPlay(): void {
    this.destroyTouchInput();
  }

  /** Cleans up resources used by the input manager */
  public destroy(): void {
    this.setListenersEnabled(false);
    this.abortController.abort();

    // Clean up gamepad resources
    this.stopGamepadPolling();
    this.connectedGamepads.clear();
    this.previousButtonStates.clear();
    this.previousAxisValues.clear();

    // Clean up touch resources
    this.destroyTouchInput();

    this.inputHandlers = [];
    this.pointerLockSuppressors.clear();
  }

  /**
   * Requests pointer lock on the renderer element.
   *
   * @gotcha Does not lock immediately: the lock is acquired on the next renderer mouse down or click, because
   * browsers require a user gesture.
   *
   * @remarks Pointer lock hides the cursor and provides raw mouse movement data,
   * useful for first-person controls.
   */
  public requestPointerLock(options?: PointerLockOptions) {
    this.pointerLockOptions = options ?? {};
    this.pointerLockRequestPending = true;
    this.pointerLockRequestInFlight = false;
    this.pointerLockRequestInFlightSince = -Infinity;
  }

  /**
   * While any owner is suppressing, clicks do not acquire pointer lock. A lock that is already
   * held is released, but the original request stays so FPS look can lock again afterwards.
   *
   * @param owner - Stable identity for the suppressor (the orbit camera node)
   * @param suppressed - True to add the owner, false to remove it
   */
  public setPointerLockSuppressed(owner: object, suppressed: boolean): void {
    const wasSuppressed = this.pointerLockSuppressors.size > 0;
    if (suppressed) this.pointerLockSuppressors.add(owner);
    else this.pointerLockSuppressors.delete(owner);
    if (this.pointerLockSuppressors.size > 0 && !wasSuppressed) this.suspendPointerLock();
  }

  /** True when an owner (such as an active orbit camera) is holding the cursor visible. */
  public isPointerLockSuppressed(): boolean {
    return this.pointerLockSuppressors.size > 0;
  }

  /**
   * Registers an input handler to receive input events.
   *
   * @gotcha Not deduplicated: a handler added twice runs twice per event.
   *
   * @param handler - The handler to add
   * @param priority - Higher priorities are called first (default 0). Handlers with equal priority
   *   keep their registration order. Use a positive value for a handler that must see events before
   *   gameplay handlers that consume them, such as a camera that owns the mouse wheel.
   * @remarks Handlers are called in order until one returns true.
   */
  public addInputHandler(handler: IInputHandler, priority: number = 0): void {
    handler.setInputManager(this);
    this.handlerPriorities.set(handler, priority);
    const index = this.inputHandlers.findIndex(existing => (this.handlerPriorities.get(existing) ?? 0) < priority);
    if (index === -1) this.inputHandlers.push(handler);
    else this.inputHandlers.splice(index, 0, handler);
  }

  /** Unregisters an input handler */
  public removeInputHandler(handler: IInputHandler): void {
    const index = this.inputHandlers.indexOf(handler);
    if (index !== -1) {
      handler.setInputManager(null);
      this.inputHandlers.splice(index, 1);
    }
  }

  /**
   * Enables or disables input processing.
   * @param enabled - When true, input events will be processed
   */
  public setInputEnabled(enabled: boolean): void {
    this.inputEnabled = enabled;
    if (!enabled) {
      this.releaseHeldInput();
    }
  }

  /** @returns True if input processing is enabled */
  public isInputEnabled(): boolean {
    return this.inputEnabled;
  }

  /** @returns An array of connected gamepads */
  public getConnectedGamepads(): Gamepad[] {
    return Array.from(this.connectedGamepads.values());
  }

  /**
   * Gets a gamepad by its index.
   * @returns The gamepad or null if not found
   */
  public getGamepad(index: number): Gamepad | null {
    return this.connectedGamepads.get(index) ?? null;
  }

  /**
   * Gets the current value of a gamepad button.
   * @returns The button value (0.0 to 1.0) or 0 if not pressed/not found
   */
  public getGamepadButtonValue(gamepadIndex: number, buttonIndex: number): number {
    const gamepad = this.connectedGamepads.get(gamepadIndex);
    if (!gamepad || buttonIndex >= gamepad.buttons.length) return 0;
    return gamepad.buttons[buttonIndex].value;
  }

  /**
   * Gets the current value of a gamepad axis.
   * @returns The axis value (-1.0 to 1.0) or 0 if not found
   */
  public getGamepadAxisValue(gamepadIndex: number, axisIndex: number): number {
    const gamepad = this.connectedGamepads.get(gamepadIndex);
    if (!gamepad || axisIndex >= gamepad.axes.length) return 0;

    const value = gamepad.axes[axisIndex];
    // Apply deadzone
    return Math.abs(value) < this.gamepadDeadzone ? 0 : value;
  }

  /** Starts polling for gamepad input */
  private startGamepadPolling(): void {
    if (this.isPollingGamepads) return;
    this.isPollingGamepads = true;
    this.pollGamepads();
  }

  /** Stops polling for gamepad input */
  private stopGamepadPolling(): void {
    if (!this.isPollingGamepads) return;
    this.isPollingGamepads = false;
    if (this.gamepadRafId !== null) {
      cancelAnimationFrame(this.gamepadRafId);
      this.gamepadRafId = null;
    }
  }

  //====================================================================================================

  private shouldIgnoreInput(): boolean {
    return !this.isInputEnabled() || !this.options.world.deref()?.isPlaying();
  }

  /** Same physical key as `ConsoleManager` console toggle (no import to avoid cycles). */
  private isEngineConsoleToggle(e: KeyboardEvent): boolean {
    return !e.repeat && (e.code === 'Backquote' || e.key === '`');
  }

  /** Legacy `e.key` names that map to one or more physical `KeyboardEvent.code` values. */
  private static readonly KEY_ALIASES: Record<string, string[]> = {
    ' ': ['Space'],
    Spacebar: ['Space'],
    Shift: ['ShiftLeft', 'ShiftRight'],
    Control: ['ControlLeft', 'ControlRight'],
    Ctrl: ['ControlLeft', 'ControlRight'],
    Alt: ['AltLeft', 'AltRight'],
    Meta: ['MetaLeft', 'MetaRight'],
    OS: ['MetaLeft', 'MetaRight'],
    Enter: ['Enter', 'NumpadEnter'],
    Esc: ['Escape'],
  };

  /**
   * Resolves a query string to one or more physical `KeyboardEvent.code` values.
   * Accepts codes directly (`KeyW`, `ShiftLeft`) and legacy `e.key` aliases (`w`, `Shift`).
   */
  private resolveToCodes(id: string): string[] {
    const alias = InputManager.KEY_ALIASES[id];
    if (alias) {
      return alias;
    }
    if (/^[a-z]$/i.test(id)) {
      return [`Key${id.toUpperCase()}`];
    }
    if (/^\d$/.test(id)) {
      return [`Digit${id}`];
    }
    // Already a KeyboardEvent.code (KeyW, ArrowUp, Space, …) or an unmapped named key
    return [id];
  }

  private setupEventListeners(): void {
    if (isNode()) {
      return;
    }

    const options = { signal: this.abortController.signal };
    window.addEventListener('keydown', this.handleKeyDown.bind(this), options);
    window.addEventListener('keyup', this.handleKeyUp.bind(this), options);
    // A key or button released while the window has no focus never sends its up event.
    window.addEventListener('blur', this.releaseHeldInput.bind(this), options);
    document.addEventListener('visibilitychange', this.handleVisibilityChange.bind(this), options);
    // The canvas misses a release over the page or outside the window; this catches it for a held button.
    window.addEventListener('mouseup', this.handleWindowMouseUp.bind(this), options);
    if (this.options.rendererDomElement) {
      this.options.rendererDomElement.addEventListener('mousedown', this.handleMouseDown.bind(this), options);
      this.options.rendererDomElement.addEventListener('mouseup', this.handleMouseUp.bind(this), options);
      this.options.rendererDomElement.addEventListener('mousemove', this.handleMouseMove.bind(this), options);
      this.options.rendererDomElement.addEventListener('click', this.handleMouseClick.bind(this), options);
      this.options.rendererDomElement.addEventListener('wheel', this.handleMouseWheel.bind(this), { ...options, passive: false });

      // Setup touch event listeners for swipe and tap detection
      this.options.rendererDomElement.addEventListener('touchstart', this.handleTouchStart.bind(this), options);
      this.options.rendererDomElement.addEventListener('touchmove', this.handleTouchMove.bind(this), options);
      this.options.rendererDomElement.addEventListener('touchend', this.handleTouchEnd.bind(this), options);
      this.options.rendererDomElement.addEventListener('touchcancel', this.handleTouchCancel.bind(this), options);
    }

    // Setup pointer lock change listeners
    document.addEventListener('pointerlockchange', this.handlePointerLockChange.bind(this), options);
    document.addEventListener('mozpointerlockchange', this.handlePointerLockChange.bind(this), options);
    document.addEventListener('webkitpointerlockchange', this.handlePointerLockChange.bind(this), options);
    document.addEventListener('pointerlockerror', this.handlePointerLockError.bind(this), options);
    document.addEventListener('mozpointerlockerror', this.handlePointerLockError.bind(this), options);
    document.addEventListener('webkitpointerlockerror', this.handlePointerLockError.bind(this), options);

    // Setup gamepad listeners if enabled
    if (this.options.enableGamepad !== false) {
      // Bind methods once to ensure we can remove them later
      this.boundHandleGamepadConnected = this.handleGamepadConnected.bind(this);
      this.boundHandleGamepadDisconnected = this.handleGamepadDisconnected.bind(this);

      window.addEventListener('gamepadconnected', this.boundHandleGamepadConnected, options);
      window.addEventListener('gamepaddisconnected', this.boundHandleGamepadDisconnected, options);

      // Check for already connected gamepads that may have been missed by the event
      const gamepads = navigator.getGamepads();
      for (const gamepad of gamepads) {
        if (gamepad) {
          this.handleGamepadConnected({ gamepad } as GamepadEvent);
        }
      }
    }
  }

  private handleKeyDown(e: KeyboardEvent): void {
    // Hold-to-repeat for the console key: we only toggle on the first keydown (ConsoleManager also checks !e.repeat).
    if (e.repeat && (e.code === 'Backquote' || e.key === '`')) {
      return;
    }
    const consoleToggle = this.isEngineConsoleToggle(e);
    // Typing into a text field (chat, forms) must not drive gameplay. The console toggle still
    // passes so the console can close itself while its own input has focus.
    if (!consoleToggle && isEditableKeyboardTarget(e.target)) {
      return;
    }
    if ((!consoleToggle && this.shouldIgnoreInput()) || (!consoleToggle && this.keys.has(e.code))) {
      return;
    }
    if (!consoleToggle) {
      this.keys.add(e.code);
      this.heldKeyNames.set(e.code, e.key);
    }
    for (const handler of this.inputHandlers) {
      if (handler.handleKeyDown(e)) {
        // Let PIE host Escape yield to pause / menus: consumed Escape must preventDefault.
        if (e.code === 'Escape' || e.key === 'Escape') {
          e.preventDefault();
        }
        break;
      }
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    // A held key always releases, even while input is ignored, so nothing stays pressed. Keys pressed before a
    // text field took focus release normally; key-ups of the field's own typing are ignored like their key-downs.
    const held = this.keys.has(e.code);
    if (!held && (this.shouldIgnoreInput() || isEditableKeyboardTarget(e.target))) {
      return;
    }
    this.keys.delete(e.code);
    this.heldKeyNames.delete(e.code);
    this.dispatchKeyUp(e);
  }

  private dispatchKeyUp(e: KeyboardEvent): void {
    for (const handler of this.inputHandlers) {
      if (handler.handleKeyUp(e)) {
        break;
      }
    }
  }

  private handleMouseDown(e: MouseEvent): void {
    if (this.shouldIgnoreInput()) {
      return;
    }
    this.tryAcquirePointerLockFromUserGesture();
    this.mouseButtons.add(e.button);
    for (const handler of this.inputHandlers) {
      if (handler.handleMouseDown(e.button, e)) {
        break;
      }
    }
  }

  private handleMouseUp(e: MouseEvent): void {
    // A held button always releases, even while input is ignored.
    if (this.shouldIgnoreInput() && !this.mouseButtons.has(e.button)) {
      return;
    }
    this.mouseButtons.delete(e.button);
    this.dispatchMouseUp(e.button, e);
  }

  private dispatchMouseUp(button: number, e: MouseEvent): void {
    for (const handler of this.inputHandlers) {
      if (handler.handleMouseUp(button, e)) {
        break;
      }
    }
  }

  /** A canvas mouseup bubbles here after the canvas handled it, so only a button still held is new. */
  private handleWindowMouseUp(e: MouseEvent): void {
    if (this.mouseButtons.has(e.button)) {
      this.handleMouseUp(e);
    }
  }

  private handleVisibilityChange(): void {
    if (hasDom() && document.visibilityState === 'hidden') {
      this.releaseHeldInput();
    }
  }

  /**
   * Sends a release to the handlers for every held key, mouse button and virtual stick, as if the player let go.
   * Runs on window blur, when the tab is hidden and when input is disabled, so no movement or fire stays on.
   */
  private releaseHeldInput(): void {
    for (const code of [...this.keys]) {
      const key = this.heldKeyNames.get(code) ?? '';
      this.keys.delete(code);
      this.heldKeyNames.delete(code);
      this.dispatchKeyUp(releaseEvent<KeyboardEvent>('KeyboardEvent', 'keyup', { code, key }));
    }
    for (const button of [...this.mouseButtons]) {
      this.mouseButtons.delete(button);
      this.dispatchMouseUp(button, releaseEvent<MouseEvent>('MouseEvent', 'mouseup', { button }));
    }
    for (const index of [...this.activeJoysticks]) {
      this.dispatchVirtualJoystick(index, { type: 'end', position: new THREE.Vector2() });
    }
  }

  private handleMouseClick(e: MouseEvent): void {
    if (this.shouldIgnoreInput()) {
      return;
    }
    this.tryAcquirePointerLockFromUserGesture();
    for (const handler of this.inputHandlers) {
      if (handler.handleMouseClick(e.button, e)) {
        break;
      }
    }
  }

  private handleMouseMove(e: MouseEvent): void {
    if (this.shouldIgnoreInput() || !this.options.rendererDomElement) {
      return;
    }
    const rect = this.options.rendererDomElement.getBoundingClientRect();
    this.mousePosition.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.mousePosition.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    for (const handler of this.inputHandlers) {
      if (handler.handleMouseMove(e)) {
        break;
      }
    }
  }

  private handleMouseWheel(e: WheelEvent): void {
    if (this.shouldIgnoreInput()) {
      return;
    }
    for (const handler of this.inputHandlers) {
      if (handler.handleMouseWheel?.(e)) {
        break;
      }
    }
  }

  /**
   * Checks if a specific key is currently pressed.
   * @param key - Prefer `KeyboardEvent.code` (`KeyW`, `ShiftLeft`). Legacy `e.key` aliases
   *   are also accepted for letters (`w`/`W` → `KeyW`) and named modifiers (`Shift` → left or right).
   * @returns True if the key is currently pressed down
   */
  public isKeyDown(key: string): boolean {
    return this.resolveToCodes(key).some(code => this.keys.has(code));
  }

  /**
   * Checks if a specific mouse button is currently pressed.
   * @param button - The button index to check (0=left, 1=middle, 2=right)
   * @returns True if the button is currently pressed down
   */
  public isMouseButtonDown(button: number): boolean {
    return this.mouseButtons.has(button);
  }

  /**
   * Clears a button from the held set. For releases the canvas never sees (outside the viewport or
   * window), which would otherwise leave a phantom pressed button.
   */
  public releaseMouseButton(button: number): void {
    this.mouseButtons.delete(button);
  }

  /**
   * Gets the current mouse position in Normalized Device Coordinates (NDC).
   * @returns A Vector2 where x ranges from -1 (left) to 1 (right), y ranges from -1 (bottom) to 1 (top)
   */
  public getMousePosition(): THREE.Vector2 {
    return this.mousePosition.clone();
  }

  /** Checks if pointer lock is currently active on the renderer element */
  public isPointerLocked(): boolean {
    if (!hasDom()) return false;
    return document.pointerLockElement === this.options.rendererDomElement;
  }

  /**
   * Releases an active pointer lock but keeps the current lock request, so the next renderer
   * click (or {@link resumePointerLock}) locks again. Use while a UI text field has focus.
   */
  public suspendPointerLock(): void {
    if (!hasDom()) return;
    if (this.isPointerLocked()) {
      document.exitPointerLock?.();
    }
  }

  /**
   * Re-acquires a lock released by {@link suspendPointerLock}. Browsers only honour this inside a
   * user gesture (e.g. a key or click handler); otherwise the next renderer click locks again.
   * No-op when nothing requested pointer lock.
   */
  public resumePointerLock(): void {
    this.tryAcquirePointerLockFromUserGesture();
  }

  /** Releases pointer lock if currently active */
  public exitPointerLock() {
    this.pointerLockOptions = null;
    this.pointerLockRequestPending = false;
    this.pointerLockRequestInFlight = false;
    this.pointerLockRequestInFlightSince = -Infinity;
    // A headless client (no DOM) still runs this, for example when the server destroys its pawn.
    if (hasDom()) {
      document.exitPointerLock?.();
    }
  }

  // Gamepad handling methods
  private handleGamepadConnected(event: GamepadEvent): void {
    const gamepad = event.gamepad;
    this.connectedGamepads.set(gamepad.index, gamepad);
    // The poll may already have seen this pad (it can show up in getGamepads() before its event); keep that state.
    this.gamepadStateFor(gamepad);

    // Start polling if we have connected gamepads and aren't already polling
    if (!this.isPollingGamepads && this.connectedGamepads.size > 0) {
      this.startGamepadPolling();
    }

    this.onGamepadConnected.invoke(gamepad);
  }

  private handleGamepadDisconnected(event: GamepadEvent): void {
    const gamepad = event.gamepad;
    this.connectedGamepads.delete(gamepad.index);
    this.previousButtonStates.delete(gamepad.index);
    this.previousAxisValues.delete(gamepad.index);

    // Stop polling if no gamepads are connected
    if (this.connectedGamepads.size === 0) {
      this.stopGamepadPolling();
    }

    this.onGamepadDisconnected.invoke(gamepad);
  }

  private pollGamepads(): void {
    if (!this.isPollingGamepads) return;

    this.gamepadRafId = requestAnimationFrame(this.pollGamepads.bind(this));

    // Skip polling if input is disabled or world is not playing
    if (this.shouldIgnoreInput()) return;

    // Process standard gamepads
    this.pollStandardGamepads();

  }

  /**
   * The last seen buttons and axes of a pad. A pad with no state yet is seeded with what it reports now, so a pad the
   * poll meets before its gamepadconnected event fires no phantom presses.
   */
  private gamepadStateFor(gamepad: Gamepad): { buttonStates: Map<number, boolean>; axisValues: Map<number, number> } {
    let buttonStates = this.previousButtonStates.get(gamepad.index);
    let axisValues = this.previousAxisValues.get(gamepad.index);
    if (!buttonStates || !axisValues) {
      buttonStates = new Map(gamepad.buttons.map((button, i) => [i, button.pressed]));
      axisValues = new Map(gamepad.axes.map((value, i) => [i, value]));
      this.previousButtonStates.set(gamepad.index, buttonStates);
      this.previousAxisValues.set(gamepad.index, axisValues);
    }
    return { buttonStates, axisValues };
  }

  /**
   * Whether the poll must stop handing out changes: a handler paused input or the world, or stopped polling. Changes
   * not yet handed out stay pending, so they are sent once input resumes.
   */
  private gamepadDispatchStopped(): boolean {
    return !this.isPollingGamepads || this.shouldIgnoreInput();
  }

  private pollStandardGamepads(): void {
    // Get all connected gamepads
    const gamepads = navigator.getGamepads();
    if (!gamepads) return;

    // Process each gamepad
    for (const gamepad of gamepads) {
      if (!gamepad) continue;

      // Update the stored gamepad reference
      this.connectedGamepads.set(gamepad.index, gamepad);
      const { buttonStates, axisValues } = this.gamepadStateFor(gamepad);

      // Check for button changes
      for (let i = 0; i < gamepad.buttons.length; i++) {
        const button = gamepad.buttons[i];
        const wasPressed = buttonStates.get(i) ?? false;
        const isPressed = button.pressed;

        // If button state changed
        if (wasPressed !== isPressed) {
          if (this.gamepadDispatchStopped()) return;
          buttonStates.set(i, isPressed);

          // Fire appropriate event
          if (isPressed) {
            // Button was pressed
            for (const handler of this.inputHandlers) {
              if (handler.handleGamepadButtonDown && handler.handleGamepadButtonDown(gamepad.index, i, button.value)) {
                break;
              }
            }
          } else {
            // Button was released
            for (const handler of this.inputHandlers) {
              if (handler.handleGamepadButtonUp && handler.handleGamepadButtonUp(gamepad.index, i)) {
                break;
              }
            }
          }
        }
      }

      // Check for axis changes
      for (let i = 0; i < gamepad.axes.length; i++) {
        const currentValue = gamepad.axes[i];
        const previousValue = axisValues.get(i) ?? 0;

        // Apply deadzone to both values for comparison
        const deadzonedCurrent = Math.abs(currentValue) < this.gamepadDeadzone ? 0 : currentValue;
        const deadzonedPrevious = Math.abs(previousValue) < this.gamepadDeadzone ? 0 : previousValue;

        // If axis value changed significantly
        if (Math.abs(deadzonedCurrent - deadzonedPrevious) > 0.01) {
          if (this.gamepadDispatchStopped()) return;
          axisValues.set(i, currentValue);

          // Notify handlers
          for (const handler of this.inputHandlers) {
            if (handler.handleGamepadAxisChange && handler.handleGamepadAxisChange(gamepad.index, i, deadzonedCurrent)) {
              break;
            }
          }
        }
      }
    }
  }






  /** Forwards a raw touch event to the optional handler hooks; returns true when one consumed it. */
  private dispatchTouchToHandlers(kind: 'start' | 'move' | 'end', e: TouchEvent): boolean {
    for (const handler of [...this.inputHandlers]) {
      let consumed = false;
      try {
        if (kind === 'start') consumed = handler.handleTouchStart?.(e) ?? false;
        else if (kind === 'move') consumed = handler.handleTouchMove?.(e) ?? false;
        else consumed = handler.handleTouchEnd?.(e) ?? false;
      } catch (error) {
        logger.error(`[InputManager] touch ${kind} handler threw`, error);
      }
      if (consumed) return true;
    }
    return false;
  }

  // Touch event handlers: raw handler hooks, then swipe and tap detection
  private handleTouchStart(e: TouchEvent): void {
    if (this.shouldIgnoreInput()) {
      return;
    }
    this.dispatchTouchToHandlers('start', e);

    // Only track single touch for swipe/tap detection
    if (e.touches.length === 1) {
      const touch = e.touches[0];
      this.touchStartPosition = new THREE.Vector2(touch.clientX, touch.clientY);
      this.touchStartTime = performance.now();
      this.touchMoved = false;
    }
  }

  private handleTouchMove(e: TouchEvent): void {
    if (this.shouldIgnoreInput()) {
      return;
    }
    if (this.dispatchTouchToHandlers('move', e) && e.cancelable) {
      e.preventDefault();
    }

    // Track if touch has moved
    if (e.touches.length === 1 && this.touchStartPosition) {
      const touch = e.touches[0];
      const currentPosition = new THREE.Vector2(touch.clientX, touch.clientY);
      const distance = this.touchStartPosition.distanceTo(currentPosition);

      if (distance > this.tapMaxMovement) {
        this.touchMoved = true;
      }
    }
  }

  private handleTouchEnd(e: TouchEvent): void {
    if (this.shouldIgnoreInput()) {
      return;
    }
    this.dispatchTouchToHandlers('end', e);

    if (!this.touchStartPosition) {
      return;
    }

    const touch = e.changedTouches[0];
    const endPosition = new THREE.Vector2(touch.clientX, touch.clientY);
    const duration = performance.now() - this.touchStartTime;
    const distance = this.touchStartPosition.distanceTo(endPosition);

    // Check for tap gesture
    if (!this.touchMoved && duration <= this.tapMaxDuration && distance <= this.tapMaxMovement) {
      this.handleTapGesture(endPosition, e);
    }
    // Check for swipe gesture
    else if (this.touchMoved && duration <= this.swipeMaxDuration && distance >= this.swipeMinDistance) {
      const velocity = (distance / duration) * 1000; // Convert to pixels per second

      if (velocity >= this.swipeMinVelocity) {
        this.handleSwipeGesture(this.touchStartPosition, endPosition, distance, duration, velocity, e);
      }
    }

    // Reset touch tracking
    this.touchStartPosition = null;
    this.touchStartTime = 0;
    this.touchMoved = false;
  }

  private handleTouchCancel(e: TouchEvent): void {
    // Always tell handlers so they can drop tracked fingers, even when input is gated.
    this.dispatchTouchToHandlers('end', e);
    // Reset touch tracking on cancel
    this.touchStartPosition = null;
    this.touchStartTime = 0;
    this.touchMoved = false;
  }

  private handleTapGesture(position: THREE.Vector2, event: TouchEvent): void {
    if (!this.options.rendererDomElement) {
      return;
    }
    // Calculate normalized position (NDC)
    const rect = this.options.rendererDomElement.getBoundingClientRect();
    const normalizedPosition = new THREE.Vector2(
      ((position.x - rect.left) / rect.width) * 2 - 1,
      -((position.y - rect.top) / rect.height) * 2 + 1
    );

    const tapData: TapData = {
      position: position.clone(),
      normalizedPosition,
      event
    };

    // Distribute to handlers
    for (const handler of this.inputHandlers) {
      if (handler.handleTap && handler.handleTap(tapData)) {
        break;
      }
    }

    // Invoke delegate
    this.onTap.invoke(tapData);
  }

  private handleSwipeGesture(
    startPosition: THREE.Vector2,
    endPosition: THREE.Vector2,
    distance: number,
    duration: number,
    velocity: number,
    event: TouchEvent
  ): void {
    // Calculate swipe direction
    const dx = endPosition.x - startPosition.x;
    const dy = endPosition.y - startPosition.y;
    const absDx = Math.abs(dx);
    const absDy = Math.abs(dy);

    let direction: SwipeDirection;
    if (absDx > absDy) {
      // Horizontal swipe
      direction = dx > 0 ? SwipeDirection.Right : SwipeDirection.Left;
    } else {
      // Vertical swipe
      direction = dy > 0 ? SwipeDirection.Down : SwipeDirection.Up;
    }

    const swipeData: SwipeData = {
      direction,
      startPosition: startPosition.clone(),
      endPosition: endPosition.clone(),
      distance,
      duration,
      velocity,
      event
    };

    // Distribute to handlers
    for (const handler of this.inputHandlers) {
      if (handler.handleSwipe && handler.handleSwipe(swipeData)) {
        break;
      }
    }

    // Invoke delegate
    this.onSwipe.invoke(swipeData);
  }

  private getEffectivePointerLockOptions(): PointerLockOptions {
    return {
      unadjustedMovement: true,
      ...this.pointerLockOptions,
    };
  }

  private markPointerLockRequestFailed(): void {
    this.pointerLockRequestInFlight = false;
    this.pointerLockRequestInFlightSince = -Infinity;
    this.pointerLockRequestPending = this.pointerLockOptions !== null && !this.isPointerLocked();
  }

  /** Request pointer lock with unadjusted movement, falling back to plain lock on failure. */
  private requestPointerLockWithFallback(element: HTMLElement, options: PointerLockOptions): void {
    const tryPlainFallback = (): void => {
      try {
        const fallbackResult = element.requestPointerLock();
        void Promise.resolve(fallbackResult).catch(() => {
          this.markPointerLockRequestFailed();
        });
      } catch {
        this.markPointerLockRequestFailed();
      }
    };

    const usePlainFallbackOnFailure = options.unadjustedMovement !== false;

    try {
      const requestResult = element.requestPointerLock(options);
      void Promise.resolve(requestResult).catch(() => {
        if (usePlainFallbackOnFailure) {
          tryPlainFallback();
        } else {
          this.markPointerLockRequestFailed();
        }
      });
    } catch {
      if (usePlainFallbackOnFailure) {
        tryPlainFallback();
      } else {
        this.markPointerLockRequestFailed();
      }
    }
  }

  private tryAcquirePointerLockFromUserGesture(): void {
    const now = performance.now();
    this.resetPointerLockInFlightIfStale(now);

    if (this.pointerLockSuppressors.size > 0) {
      return;
    }
    if (!this.pointerLockOptions || !this.pointerLockRequestPending || this.isPointerLocked()) {
      return;
    }
    if (this.pointerLockRequestInFlight) {
      return;
    }

    if (now - this.pointerLockLastUnlockTimestamp < InputManager.POINTER_LOCK_REACQUIRE_COOLDOWN_MS) {
      return;
    }

    const rendererElement = this.options.rendererDomElement;
    if (!rendererElement?.requestPointerLock) {
      return;
    }

    this.pointerLockRequestInFlight = true;
    this.pointerLockRequestInFlightSince = now;
    this.pointerLockRequestPending = false;

    this.requestPointerLockWithFallback(rendererElement, this.getEffectivePointerLockOptions());
  }

  private resetPointerLockInFlightIfStale(now: number): void {
    if (!this.pointerLockRequestInFlight) {
      return;
    }
    if (now - this.pointerLockRequestInFlightSince < InputManager.POINTER_LOCK_IN_FLIGHT_TIMEOUT_MS) {
      return;
    }

    this.pointerLockRequestInFlight = false;
    this.pointerLockRequestInFlightSince = -Infinity;
    this.pointerLockRequestPending = this.pointerLockOptions !== null && !this.isPointerLocked();
  }

  // Handle pointer lock change events
  private handlePointerLockChange(): void {
    const isLockedNow = this.isPointerLocked();
    if (this.pointerLockWasLockedLastCheck && !isLockedNow) {
      this.pointerLockLastUnlockTimestamp = performance.now();
    }

    this.pointerLockWasLockedLastCheck = isLockedNow;
    this.pointerLockRequestInFlight = false;
    this.pointerLockRequestInFlightSince = -Infinity;

    if (isLockedNow) {
      this.pointerLockRequestPending = false;
    } else if (this.pointerLockOptions) {
      this.pointerLockRequestPending = true;
    }
  }

  // Handle pointer lock request failures
  private handlePointerLockError(): void {
    this.pointerLockRequestInFlight = false;
    this.pointerLockRequestInFlightSince = -Infinity;
    this.pointerLockRequestPending = this.pointerLockOptions !== null && !this.isPointerLocked();
  }

  // Touch input setup and management methods
  private async setupTouchInput(): Promise<void> {
    // A second beginPlay must not stack a second pair of sticks.
    this.destroyTouchInput();
    if (isNode()) {
      return;
    }
    await this.buildVirtualJoysticks();
  }

  /** The sticks the options ask for, or null when this device gets none. */
  private resolveSticksToCreate(): Array<{ index: VirtualJoystickIndex; config: ResolvedVirtualJoystickStickOptions }> | null {
    const virtualJoystickOptions = this.options.virtualJoystickOptions;
    const enabled = resolveVirtualJoystickEnabled(virtualJoystickOptions);
    if (enabled === false) {
      return null;
    }
    if (enabled === 'auto' && !isMobileBrowser() && !isDebugTouchInputEnabled()) {
      return null;
    }
    if (!this.options.gameContainer) {
      return null;
    }

    const sticksToCreate = [VirtualJoystickIndex.Left, VirtualJoystickIndex.Right]
      .map((index) => ({
        index,
        config: resolveVirtualJoystickStickOptions(index, virtualJoystickOptions),
      }))
      .filter((entry): entry is { index: VirtualJoystickIndex; config: ResolvedVirtualJoystickStickOptions } => (
        entry.config !== null
      ));
    return sticksToCreate.length > 0 ? sticksToCreate : null;
  }

  /** Cannot import nipplejs at module load: it needs the window global. */
  private async loadNipple(): Promise<NippleModule> {
    const nipplejs = await import('nipplejs');
    return (nipplejs.default || nipplejs) as NippleModule;
  }

  private async buildVirtualJoysticks(): Promise<void> {
    const sticksToCreate = this.resolveSticksToCreate();
    const container = this.options.gameContainer;
    if (!sticksToCreate || !container) {
      return;
    }

    const generation = this.touchSetupGeneration;
    const nippleModule = await this.loadNipple();
    // endPlay or another beginPlay ran while nipplejs loaded: these sticks belong to a session that is over.
    if (generation !== this.touchSetupGeneration) {
      return;
    }

    const debugTouchInput = isDebugTouchInputEnabled();
    try {
      for (const { index, config } of sticksToCreate) {
        const zoneElement = document.createElement('div');
        const zoneName = index === VirtualJoystickIndex.Left ? 'left' : 'right';
        zoneElement.dataset.genesysVirtualJoystickZone = zoneName;
        applyVirtualJoystickZoneStyles(zoneElement, config.zone);
        zoneElement.style.visibility = this.virtualJoystickVisible ? 'visible' : 'hidden';
        if (debugTouchInput) {
          zoneElement.style.border = index === VirtualJoystickIndex.Left
            ? '2px solid rgba(255, 0, 0, 0.5)'
            : '2px solid rgba(0, 0, 255, 0.5)';
          zoneElement.style.backgroundColor = index === VirtualJoystickIndex.Left
            ? 'rgba(255, 0, 0, 0.1)'
            : 'rgba(0, 0, 255, 0.1)';
          zoneElement.style.boxSizing = 'border-box';
        }
        container.appendChild(zoneElement);

        if (index === VirtualJoystickIndex.Left) {
          this.leftJoystickZone = zoneElement;
        } else {
          this.rightJoystickZone = zoneElement;
        }

        const stick = nippleModule.create({
          zone: zoneElement,
          mode: config.mode,
          position: toNipplePosition(config.position),
          size: config.size,
          color: config.color,
          fadeTime: config.fadeTime,
          restOpacity: config.opacity,
          threshold: config.threshold,
          catchDistance: config.catchDistance,
        });

        this.virtualJoysticks.set(index, stick);

        const handler = this.handleVirtualJoystickEvent.bind(this, index);
        stick.on('start', handler);
        stick.on('move', handler);
        stick.on('end', handler);
      }
    } catch (error) {
      logger.warn('Failed to initialize virtual joystick:', error);
    }
  }

  private destroyTouchInput(): void {
    this.touchSetupGeneration++;
    if (this.leftJoystickZone) {
      this.leftJoystickZone.remove();
      this.leftJoystickZone = null;
    }
    if (this.rightJoystickZone) {
      this.rightJoystickZone.remove();
      this.rightJoystickZone = null;
    }
    for (const joystick of this.virtualJoysticks.values()) {
      joystick.destroy();
    }
    this.virtualJoysticks.clear();
    // A stick removed mid-drag sends no end of its own.
    for (const index of [...this.activeJoysticks]) {
      this.dispatchVirtualJoystick(index, { type: 'end', position: new THREE.Vector2() });
    }
  }

  // Virtual joystick event handlers
  private handleVirtualJoystickEvent(index: VirtualJoystickIndex, event: nipplejs.EventData, output: nipplejs.JoystickOutputData): void {
    if (event.type !== 'start' && event.type !== 'move' && event.type !== 'end') {
      return;
    }
    // A stick that started always gets its end, even while input is ignored.
    if (this.shouldIgnoreInput() && !(event.type === 'end' && this.activeJoysticks.has(index))) {
      return;
    }
    this.dispatchVirtualJoystick(index, {
      type: event.type,
      position: new THREE.Vector2(output.position.x, output.position.y),
    });
  }

  private dispatchVirtualJoystick(index: VirtualJoystickIndex, joystickData: VirtualJoystickData): void {
    if (joystickData.type === 'end') {
      this.activeJoysticks.delete(index);
    } else {
      this.activeJoysticks.add(index);
    }
    for (const handler of this.inputHandlers) {
      if (handler.handleVirtualJoystick && handler.handleVirtualJoystick(index, joystickData)) {
        break;
      }
    }
  }

  /** Checks if virtual joystick is enabled */
  public isVirtualJoystickEnabled(): boolean {
    return this.virtualJoysticks.size > 0;
  }

  /**
   * Shows the virtual joystick by setting visibility to visible.
   * The request is remembered: sticks created later (they load after `beginPlay`, and again after each replay) start
   * visible too.
   */
  public showVirtualJoystick(): void {
    this.virtualJoystickVisible = true;
    if (this.leftJoystickZone) {
      this.leftJoystickZone.style.visibility = 'visible';
    }
    if (this.rightJoystickZone) {
      this.rightJoystickZone.style.visibility = 'visible';
    }
  }

  /**
   * Hides the virtual joystick by setting visibility to hidden.
   * The joystick will still capture events but won't be visible. The request is remembered: sticks created later
   * (they load after `beginPlay`, and again after each replay) start hidden too.
   */
  public hideVirtualJoystick(): void {
    this.virtualJoystickVisible = false;
    if (this.leftJoystickZone) {
      this.leftJoystickZone.style.visibility = 'hidden';
    }
    if (this.rightJoystickZone) {
      this.rightJoystickZone.style.visibility = 'hidden';
    }
  }

  /**
   * Checks if the virtual joystick is currently visible.
   * @returns True if visible, false if hidden or not initialized
   */
  public isVirtualJoystickVisible(): boolean {
    const zones = [this.leftJoystickZone, this.rightJoystickZone].filter((zone): zone is HTMLElement => zone !== null);
    if (zones.length === 0) {
      return false;
    }
    return zones.some((zone) => zone.style.visibility !== 'hidden');
  }
}

/**
 * Base class for input handlers providing default implementations for all methods.
 *
 * @public @derived reachable
 */
export class BaseInputHandler implements IInputHandler {
  protected inputManager: InputManager | null = null;

  public handleKeyDown(e: KeyboardEvent): boolean {
    return false;
  }

  public handleKeyUp(e: KeyboardEvent): boolean {
    return false;
  }

  public handleMouseDown(button: MouseButton, e: MouseEvent): boolean {
    return false;
  }

  public handleMouseUp(button: MouseButton, e: MouseEvent): boolean {
    return false;
  }

  public handleMouseMove(e: MouseEvent): boolean {
    return false;
  }

  public handleMouseClick(button: MouseButton, e: MouseEvent): boolean {
    return false;
  }

  public handleMouseWheel(e: WheelEvent): boolean {
    return false;
  }

  public handleGamepadButtonDown(gamepadIndex: number, buttonIndex: number, value: number): boolean {
    return false;
  }

  public handleGamepadButtonUp(gamepadIndex: number, buttonIndex: number): boolean {
    return false;
  }

  public handleGamepadAxisChange(gamepadIndex: number, axisIndex: number, value: number): boolean {
    return false;
  }

  public handleVirtualJoystick(index: VirtualJoystickIndex, joystickData: VirtualJoystickData): boolean {
    return false;
  }

  public handleSwipe(swipeData: SwipeData): boolean {
    return false;
  }

  public handleTap(tapData: TapData): boolean {
    return false;
  }

  public handleTouchStart(e: TouchEvent): boolean {
    return false;
  }

  public handleTouchMove(e: TouchEvent): boolean {
    return false;
  }

  public handleTouchEnd(e: TouchEvent): boolean {
    return false;
  }

  public setInputManager(manager: InputManager | null): void {
    this.inputManager = manager;
  }
}
