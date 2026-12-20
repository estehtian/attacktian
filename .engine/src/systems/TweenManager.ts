/**
 * Per-world owner of Tween.js tweens, created by `World` and advanced from its tick.
 * Tweens run on this manager's own millisecond clock, which advances only by the world's delta time.
 *
 * @gotcha A tween passed to `addTween` keeps Tween.js's wall-clock default: start it with `getCurrentTime()`, or
 * it never progresses on this clock. Tweens from `createTween` default to this clock.
 * @see TimerSystem - delayed or repeating callbacks instead of property tweens.
 *
 * @module
 */

import * as TWEEN from '@tweenjs/tween.js';
import * as THREE from 'three';

import { ObjectTracker } from './ObjectTracker.js';

import type { World } from '../game/World.js';

/**
 * Per-world owner of Tween.js tweens, created by `World` and advanced from its tick. Tweens run on this manager's own
 * millisecond clock, which advances only by the world's delta time.
 *
 * @public @derived reachable
 */
export class TweenManager {
  private world: World;
  private currentTime: number = 0;
  private tweens: Set<TWEEN.Tween<any>> = new Set();

  constructor(world: World) {
    ObjectTracker.track(this);
    this.world = world;
  }

  /**
   * Creates a new tween and automatically tracks it.
   *
   * @remarks
   * `start`, `pause` and `resume` without a time use this manager's clock (`getCurrentTime`). The tween leaves the
   * managed set when it completes or stops, also when you set your own `onComplete` or `onStop`, and starting it
   * again adds it back.
   */
  public createTween<T extends Record<string, any>>(object: T): TWEEN.Tween<T> {
    const tween = new TWEEN.Tween(object);
    this.tweens.add(tween);

    // Default the start, pause and resume time to this clock instead of Tween.js's wall clock
    const start = tween.start.bind(tween);
    const pause = tween.pause.bind(tween);
    const resume = tween.resume.bind(tween);
    tween.start = (time = this.currentTime, overrideStartingValues?: boolean) => {
      this.tweens.add(tween);
      return start(time, overrideStartingValues);
    };
    tween.pause = (time = this.currentTime) => pause(time);
    tween.resume = (time = this.currentTime) => resume(time);

    // Auto-remove when complete or stopped; a user callback runs after the removal instead of replacing it
    const onComplete = tween.onComplete.bind(tween);
    const onStop = tween.onStop.bind(tween);
    tween.onComplete = callback => onComplete(value => {
      this.tweens.delete(tween);
      callback?.(value);
    });
    tween.onStop = callback => onStop(value => {
      this.tweens.delete(tween);
      callback?.(value);
    });
    tween.onComplete();
    tween.onStop();

    return tween;
  }

  /**
   * Manually add an existing tween to be managed.
   *
   * @gotcha Unlike `createTween` it is never auto-removed when the tween completes; call `removeTween` yourself.
   */
  public addTween(tween: TWEEN.Tween<any>): void {
    this.tweens.add(tween);
  }

  /** Remove a tween from management (doesn't stop it) */
  public removeTween(tween: TWEEN.Tween<any>): void {
    this.tweens.delete(tween);
  }

  /** Stop and remove a tween */
  public stopTween(tween: TWEEN.Tween<any>): void {
    tween.stop();
    this.tweens.delete(tween);
  }

  /**
   * Update all managed tweens with delta time.
   * Called automatically by the world.
   */
  @THREE.profile
  public update(deltaTime: number): void {
    this.currentTime += deltaTime * 1000; // Convert to milliseconds

    // Update all tweens with explicit time
    for (const tween of this.tweens) {
      tween.update(this.currentTime);
    }
  }

  /** @returns Current time in milliseconds */
  public getCurrentTime(): number {
    return this.currentTime;
  }

  /** Stop all tweens and clear */
  public destroy(): void {
    for (const tween of this.tweens) {
      tween.stop();
    }
    this.tweens.clear();
  }

  /** @returns Number of active tweens */
  public getActiveTweenCount(): number {
    return this.tweens.size;
  }
}

