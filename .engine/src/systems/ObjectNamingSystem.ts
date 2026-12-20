/**
 * Static helper that names engine objects `ClassName_N` from a per-class counter; `World`, `GameMode`, `Prefab`,
 * `Pawn`, `Controller` and `PlayerStart` call it in their constructors.
 *
 * @gotcha Counters are process-wide and never reset, so a name depends on creation order across all worlds.
 *
 * @module
 */

import { ClassRegistry } from './ClassRegistry.js';

export class ObjectNamingSystem {
  private static counters: Map<string, number> = new Map();

  /** Generates a unique name for an object */
  public static generateName(object: any): string {
    const className = ClassRegistry.getClassOrConstructorName(object);
    const counter = this.counters.get(className) ?? 0;
    this.counters.set(className, counter + 1);
    return `${className}_${counter}`;
  }
}
