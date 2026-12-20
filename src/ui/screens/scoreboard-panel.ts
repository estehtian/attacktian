/**
 * ScoreboardPanel — ranked player list (name, kills, deaths) used for the
 * in-match Tab scoreboard and the end-of-match results.
 *
 * Small custom DOM plate in the same style as GoalDisplay. Player names come
 * from the network, so every string is written with textContent (Safe UI).
 */

export interface ScoreboardRow {
  name: string;
  kills: number;
  deaths: number;
  /** This machine's player: highlighted. */
  isLocal: boolean;
}

export interface ScoreboardView {
  title: string;
  subtitle: string;
  rows: readonly ScoreboardRow[];
}

export class ScoreboardPanel {
  private root: HTMLElement | null = null;
  private title: HTMLElement | null = null;
  private subtitle: HTMLElement | null = null;
  private body: HTMLElement | null = null;

  constructor(container: HTMLElement) {
    const root = document.createElement('div');
    root.dataset.hud = 'scoreboard';
    root.style.cssText = `
      position: absolute;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      min-width: min(420px, 90vw);
      max-width: 90vw;
      padding: 20px 24px;
      background: rgba(10, 12, 16, 0.82);
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 10px;
      color: #ffffff;
      font-family: sans-serif;
      pointer-events: none;
      z-index: 9990;
      display: none;
    `;

    this.title = document.createElement('div');
    this.title.style.cssText = 'font-size: 26px; font-weight: 700; text-align: center; color: #ffd700;';
    this.subtitle = document.createElement('div');
    this.subtitle.style.cssText = 'font-size: 13px; text-align: center; color: #a8adb8; margin: 4px 0 14px;';

    const table = document.createElement('table');
    table.style.cssText = 'width: 100%; border-collapse: collapse; font-size: 15px;';
    const head = document.createElement('tr');
    for (const [label, align] of [['Player', 'left'], ['Kills', 'right'], ['Deaths', 'right']] as const) {
      const th = document.createElement('th');
      th.textContent = label;
      th.style.cssText = `text-align: ${align}; padding: 4px 8px; font-size: 11px; letter-spacing: 0.6px;
        text-transform: uppercase; color: #a8adb8; font-weight: 400;`;
      head.appendChild(th);
    }
    const thead = document.createElement('thead');
    thead.appendChild(head);
    this.body = document.createElement('tbody');
    table.append(thead, this.body);

    root.append(this.title, this.subtitle, table);
    container.appendChild(root);
    this.root = root;
  }

  public show(view: ScoreboardView): void {
    if (!this.root || !this.body) return;
    if (this.title) this.title.textContent = view.title;
    if (this.subtitle) {
      this.subtitle.textContent = view.subtitle;
      this.subtitle.style.display = view.subtitle ? '' : 'none';
    }

    this.body.replaceChildren();
    view.rows.forEach((row, index) => {
      const tr = document.createElement('tr');
      tr.style.background = row.isLocal ? 'rgba(74, 158, 255, 0.22)' : 'transparent';
      const cells: Array<[string, 'left' | 'right']> = [
        [`${index + 1}. ${row.name}`, 'left'],
        [String(row.kills), 'right'],
        [String(row.deaths), 'right'],
      ];
      for (const [text, align] of cells) {
        const td = document.createElement('td');
        td.textContent = text;
        td.style.cssText = `text-align: ${align}; padding: 6px 8px; font-variant-numeric: tabular-nums;`;
        tr.appendChild(td);
      }
      this.body!.appendChild(tr);
    });

    this.root.style.display = '';
  }

  public hide(): void {
    if (this.root) this.root.style.display = 'none';
  }

  public destroy(): void {
    this.root?.remove();
    this.root = null;
    this.title = null;
    this.subtitle = null;
    this.body = null;
  }
}
