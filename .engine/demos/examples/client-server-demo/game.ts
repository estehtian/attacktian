import { ClientServerDemo } from './game_loop.js';

import type * as ENGINE from '@gnsx/genesys.js';


export function main(container: HTMLElement): ENGINE.IGameLoop {
  return new ClientServerDemo(container);
}
