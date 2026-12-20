/**
 * BTDebugHud — developer overlay, mounted only when `DEBUG` is on (const.ts).
 *
 * F3 shows each enemy's behavior tree live: the nodes, the running path, each node's
 * status and the blackboard. F4 turns on each enemy's path line (green) and target
 * sphere (red) from NpcMovementNode. The navmesh itself is the engine console's
 * `show navmesh`.
 *
 * Plain HTML: a dense developer dump, not game UI. Node names and blackboard values
 * come from code, not from players.
 */

import * as ENGINE from '@gnsx/genesys.js';

import { FpsEnemyPawn } from '../../enemies/fps-enemy-pawn.js';

const REFRESH_MS = 150;
const TOAST_MS = 2000;

const STYLES = `
.bt-debug { position: absolute; top: 8px; right: 8px; width: 320px; max-height: calc(100% - 16px);
  overflow-y: auto; background: rgba(10,12,18,0.88); border: 1px solid rgba(255,255,255,0.12);
  border-radius: 6px; font: 11px/18px 'Courier New', monospace; color: #ddd; z-index: 9999; }
.bt-debug__title { display: flex; justify-content: space-between; padding: 6px 8px; font-weight: bold;
  color: #fff; background: rgba(255,255,255,0.06); border-bottom: 1px solid rgba(255,255,255,0.1); }
.bt-debug__hint { color: #888; font-weight: normal; }
.bt-debug__enemy { border-bottom: 1px solid rgba(255,255,255,0.07); padding-bottom: 4px; }
.bt-debug__header { padding: 4px 8px; color: #fff; background: rgba(255,255,255,0.05); }
.bt-debug__muted { color: #888; }
.bt-debug__row { display: flex; justify-content: space-between; padding-right: 4px;
  border-left: 2px solid transparent; }
.bt-debug__row--active { border-left-color: rgba(255,255,255,0.3); font-weight: bold; }
.bt-debug__row--active.is-Running { background: rgba(240,192,64,0.08); }
.bt-debug__row--active.is-Success { background: rgba(93,219,106,0.06); }
.bt-debug__row--active.is-Failure { background: rgba(224,85,85,0.06); }
.bt-debug__type { color: #88aaff; }
.bt-debug__status { color: #666; white-space: nowrap; margin-left: 8px; }
.is-Running > .bt-debug__status { color: #f0c040; }
.is-Success > .bt-debug__status { color: #5ddb6a; }
.is-Failure > .bt-debug__status { color: #e05555; }
.bt-debug__section { padding: 2px 4px; font-size: 10px; line-height: 16px; color: #bbb;
  border-top: 1px solid rgba(255,255,255,0.07); }
.bt-debug__section b { color: #666; font-weight: normal; letter-spacing: 0.5px; }
.bt-debug__key { color: #88aaff; }
.bt-debug__toast { position: absolute; bottom: 24px; left: 50%; transform: translateX(-50%);
  padding: 5px 14px; border-radius: 4px; background: rgba(10,12,18,0.88);
  border: 1px solid rgba(255,255,255,0.18); font: 12px 'Courier New', monospace; color: #fff;
  pointer-events: none; z-index: 10000; transition: opacity 0.5s; }
`;

const STATUS_LABEL: Record<string, string> = {
  [ENGINE.BehaviorStatus.Running]: '⟳ Running',
  [ENGINE.BehaviorStatus.Success]: '✓ Success',
  [ENGINE.BehaviorStatus.Failure]: '✗ Failure',
};

function renderNode(node: ENGINE.BehaviorNode, depth: number, activePath: Set<ENGINE.BehaviorNode>): string {
  const status = node.getStatus();
  const active = activePath.has(node) ? ' bt-debug__row--active' : '';
  const type = node instanceof ENGINE.SelectorNode ? '[Sel] ' : node instanceof ENGINE.SequenceNode ? '[Seq] ' : '';
  let html = `<div class="bt-debug__row${active} is-${status ?? 'Idle'}" style="padding-left:${4 + depth * 16}px">
    <span><span class="bt-debug__type">${type}</span>${node.name}</span>
    <span class="bt-debug__status">${status ? STATUS_LABEL[status] ?? status : '— Idle'}</span></div>`;
  if (node instanceof ENGINE.CompositeNode) {
    for (const child of node.getChildren()) html += renderNode(child, depth + 1, activePath);
  }
  return html;
}

function renderEnemy(enemy: FpsEnemyPawn, index: number): string {
  const bt = enemy.getBTNode();
  const player = bt?.getBlackboard().getValue<ENGINE.SceneNode>('PlayerActor');
  const distance = player
    ? ` <span class="bt-debug__muted">${enemy.getWorldPosition().distanceTo(player.getWorldPosition()).toFixed(1)}m</span>`
    : '';
  let html = `<div class="bt-debug__enemy"><div class="bt-debug__header">Enemy #${index + 1}${distance}
    <div class="bt-debug__muted">${bt?.getCurrentBehaviorDescription() ?? 'No BT'}</div></div>`;
  if (bt?.rootNode) {
    html += renderNode(bt.rootNode, 0, new Set(bt.getCurrentExecutionPath()));
    const entries = Object.entries(bt.getBlackboard().getDebugInfo());
    html += '<div class="bt-debug__section"><b>BLACKBOARD</b>';
    html += entries.length === 0
      ? '<div class="bt-debug__muted">empty</div>'
      : entries.map(([key, value]) => `<div><span class="bt-debug__key">${key}</span>: ${String(value)}</div>`).join('');
    html += '</div>';
  } else {
    html += `<div class="bt-debug__header bt-debug__muted">${bt ? 'Tree not started' : 'No BehaviorTreeNode'}</div>`;
  }
  return `${html}</div>`;
}

export class BTDebugHud {
  private readonly root: HTMLDivElement;
  private readonly panel: HTMLDivElement;
  private readonly content: HTMLDivElement;
  private readonly toast: HTMLDivElement;
  private isPanelOpen = false;
  private isPathsOn = false;
  private refreshTimer: ReturnType<typeof setInterval> | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'F3') {
      event.preventDefault();
      this.isPanelOpen = !this.isPanelOpen;
      this.panel.style.display = this.isPanelOpen ? '' : 'none';
      this.refresh();
    } else if (event.key === 'F4') {
      event.preventDefault();
      this.isPathsOn = !this.isPathsOn;
      this.refresh();
      this.showToast(this.isPathsOn ? '[F4] NPC paths ON' : '[F4] NPC paths OFF');
    }
  };

  constructor(private readonly world: ENGINE.World) {
    const container = world.gameContainer;
    if (!container) throw new Error('BTDebugHud requires world.gameContainer');

    this.root = document.createElement('div');
    this.root.innerHTML = `
      <div class="bt-debug" style="display:none">
        <div class="bt-debug__title"><span>BT Debugger</span><span class="bt-debug__hint">[F3] BT · [F4] nav paths</span></div>
        <div></div>
      </div>
      <div class="bt-debug__toast" style="opacity:0"></div>`;
    const style = document.createElement('style');
    style.textContent = STYLES;
    this.root.prepend(style);
    this.panel = this.root.querySelector('.bt-debug') as HTMLDivElement;
    this.content = this.panel.lastElementChild as HTMLDivElement;
    this.toast = this.root.querySelector('.bt-debug__toast') as HTMLDivElement;
    container.appendChild(this.root);
  }

  public initialize(): void {
    document.addEventListener('keydown', this.onKeyDown);
  }

  public destroy(): void {
    document.removeEventListener('keydown', this.onKeyDown);
    this.isPanelOpen = false;
    this.isPathsOn = false;
    this.refresh();
    if (this.toastTimer !== null) clearTimeout(this.toastTimer);
    this.root.remove();
  }

  /** Redraw now, and keep redrawing every REFRESH_MS only while the panel or the paths are on. */
  private refresh(): void {
    this.update();
    const wanted = this.isPanelOpen || this.isPathsOn;
    if (wanted && this.refreshTimer === null) {
      this.refreshTimer = setInterval(() => this.update(), REFRESH_MS);
    } else if (!wanted && this.refreshTimer !== null) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }
  }

  private update(): void {
    const enemies = this.world.getNodes(FpsEnemyPawn);
    // Every enemy's path overlay follows F4, including enemies spawned since.
    for (const enemy of enemies) {
      const movement = enemy.getNode(ENGINE.NpcMovementNode);
      if (movement && movement.isDebugVisualizationEnabled() !== this.isPathsOn) {
        movement.setDebugVisualizationEnabled(this.isPathsOn);
      }
    }
    if (!this.isPanelOpen) return;
    this.content.innerHTML = enemies.length === 0
      ? '<div class="bt-debug__header bt-debug__muted">No enemies alive</div>'
      : enemies.map(renderEnemy).join('');
  }

  private showToast(message: string): void {
    this.toast.textContent = message;
    this.toast.style.opacity = '1';
    if (this.toastTimer !== null) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.toast.style.opacity = '0';
      this.toastTimer = null;
    }, TOAST_MS);
  }
}
