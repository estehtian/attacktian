import type * as ENGINE from '@gnsx/genesys.js';

/**
 * Symbol-based interface marker for runtime checking
 */
export const INTERACTABLE_TAG = Symbol('IInteractable');

/**
 * Interface for nodes that can be interacted with
 */
export interface IInteractable {
  [INTERACTABLE_TAG]: true;
  interact(): void;
}

/**
 * Type guard to check if an node implements IInteractable
 */
export function isInteractable(node: object): node is ENGINE.SceneNode & IInteractable {
  return INTERACTABLE_TAG in node && typeof (node as any).interact === 'function';
}

