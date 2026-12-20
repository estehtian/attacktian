/**
 * In-game developer console owned by `World` (its `consoleManager` field): a backquote-toggled DOM overlay with
 * history and completion that dispatches typed commands to registered handler objects.
 *
 * @gotcha Handlers are held strongly and not deduplicated: call `removeCommandHandler` on teardown or the commands
 * stay live and the object leaks.
 * @gotcha While the console is open it consumes every keyboard and mouse event, so gameplay input stops.
 * @see ConsoleVariableManager - numeric console variables that the console can read and set.
 *
 * @remarks
 * A command is a method marked with the `ConsoleCommand` decorator on a handler's class. Input is split on spaces,
 * the first word is lowercased, and the method's returned string is printed. Dispatch order:
 * 1. The first handler whose class has a decorated command with that name.
 * 2. Each handler's optional `handleDynamicCommand`; the first non-null result wins.
 * 3. The built-ins help, clear and version, matched against the whole input line.
 *
 * Completion also reads optional `getDynamicCommandEntries`, `getDynamicArgumentValues` and
 * `getDynamicArgumentSuggestions` methods on handlers. The overlay never opens in published games or headless worlds.
 *
 * @module
 */

import { isEditableKeyboardTarget } from '../utils/isEditableKeyboardTarget.js';
import { logger } from '../utils/Logger.js';
import { isPublishedGame } from '../utils/Utils.js';

import { buildConsoleHelpPageHtml } from './consoleHelpPage.js';
import { cycleConsoleSuggestion, getCommandArgumentChoices, queryConsoleSuggestions, resolveUniqueCommandForPrefix } from './consoleSuggestions.js';
import { BaseInputHandler } from './InputManager.js';
import { ObjectTracker } from './ObjectTracker.js';

import type { ConsoleArgumentChoice, ConsoleCommandEntry, ConsoleCompletion } from './consoleSuggestions.js';
import type { MouseButton } from './InputManager.js';

/** @internal @derived */
export interface ConsoleCommandInfo {
  name: string;
  description: string;
  method: Function;
}

const CONSOLE_COMMANDS_SYMBOL = Symbol('consoleCommands');

const BUILTIN_CONSOLE_COMMANDS: readonly ConsoleCommandEntry[] = [
  { name: 'help', description: 'Show this help page in browser' },
  { name: 'clear', description: 'Clear the console output' },
  { name: 'version', description: 'Show console version' },
];

/**
 * Decorator to register a console command.
 *
 * @gotcha Commands live in a static map on the class: a decorated subclass of a class that already has commands adds
 * to the base map, so base-class handlers also expose the subclass commands.
 *
 * @param name - The command name (matched case-insensitively)
 * @param description - Human-readable description of what the command does
 * @public @derived decorator
 */
export function ConsoleCommand(name: string, description: string) {
  return function (target: any, propertyKey: string, descriptor: PropertyDescriptor) {
    target.constructor[CONSOLE_COMMANDS_SYMBOL] ??= new Map<string, ConsoleCommandInfo>();

    const commands = target.constructor[CONSOLE_COMMANDS_SYMBOL] as Map<string, ConsoleCommandInfo>;
    commands.set(name.toLowerCase(), {
      name,
      description,
      method: descriptor.value
    });
  };
}

/**
 * In-game developer console owned by `World` (its `consoleManager` field): a backquote-toggled DOM overlay with history
 * and completion that dispatches typed commands to registered handler objects.
 *
 * @public @derived reachable
 */
export class ConsoleManager extends BaseInputHandler {
  private abortController = new AbortController();
  private container: HTMLElement | null = null;
  private consoleWrapper: HTMLElement | null = null;
  private isConsoleVisible: boolean = false;
  private handlers: any[] = [];
  private executeCommand: (cmd: string) => void;
  private focusTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    super();
    ObjectTracker.track(this);
    this.executeCommand = () => {};
  }

  /** @gotcha A silent no-op until the console overlay has been opened once, and always in headless worlds. */
  public executeConsoleCommand(cmd: string): void {
    if (this.executeCommand) {
      this.executeCommand(cmd);
    }
  }

  public destroy(): void {
    if (this.focusTimer !== null) {
      clearTimeout(this.focusTimer);
      this.focusTimer = null;
    }
    if (this.container) {
      this.container.remove();
    }
    this.inputManager?.removeInputHandler(this);
    this.abortController.abort();
  }

  public addCommandHandler(handler: any) {
    this.handlers.push(handler);
  }

  public removeCommandHandler(handler: any) {
    this.handlers = this.handlers.filter((h) => h !== handler);
  }

  private openHelpPage(): void {
    const helpCommands = this.collectCommandEntries().map(entry => ({
      name: entry.name,
      description: entry.description,
      arguments: getCommandArgumentChoices(
        entry,
        this.argumentValuesFor(entry.name),
        this.argumentChoicesFor(entry.name),
      ),
    }));

    const html = buildConsoleHelpPageHtml(helpCommands);

    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank');
  }

  public override handleKeyDown(e: KeyboardEvent): boolean {
    if (isPublishedGame()) {
      return false;
    }
    // Prefer physical key (`e.code`) so layouts where ` doesn't produce e.key === '`' still work (e.g. many ES/LATAM keyboards).
    if (!e.repeat && (e.code === 'Backquote' || e.key === '`')) {
      // A backquote typed into another text field (e.g. chat) is text, not a console toggle.
      if (!this.isConsoleVisible && isEditableKeyboardTarget(e.target)) {
        return true;
      }
      this.toggleConsole();
      return true;
    }
    return this.isConsoleVisible;
  }

  public override handleKeyUp(e: KeyboardEvent): boolean {
    return this.isConsoleVisible;
  }

  public override handleMouseDown(button: MouseButton, e: MouseEvent): boolean {
    return this.isConsoleVisible;
  }

  public override handleMouseUp(button: MouseButton, e: MouseEvent): boolean {
    return this.isConsoleVisible;
  }

  public override handleMouseMove(e: MouseEvent): boolean {
    return this.isConsoleVisible;
  }

  public override handleMouseClick(button: MouseButton, e: MouseEvent): boolean {
    return this.isConsoleVisible;
  }

  //====================================================================================================

  private createConsole(parent: HTMLElement): { container: HTMLElement, consoleWrapper: HTMLElement } {
    // Create wrapper
    const container = document.createElement('div');
    container.style.width = '50%';
    container.style.position = 'absolute';
    container.style.top = '10px';
    container.style.left = '50%';
    container.style.transform = 'translateX(-50%)';
    container.style.zIndex = '100'; // Make sure it appears above the canvas
    container.style.pointerEvents = 'auto'; // Make sure it receives clicks

    // Create console UI wrapper
    const consoleWrapper = document.createElement('div');
    consoleWrapper.style.display = 'none'; // Hidden by default
    consoleWrapper.style.width = '100%'; // Ensure wrapper takes full width of container
    container.appendChild(consoleWrapper);

    // Create output area
    const output = document.createElement('div');
    output.id = 'console-output';
    output.style.cssText = `
      width: calc(100% - 20px);
      height: 500px;
      overflow-y: auto;
      background-color: #000;
      color: #0f0;
      padding: 10px;
      font-size: 14px;
      margin-bottom: 10px;
      white-space: pre-wrap;
      border-radius: 4px;
      font-family: monospace;
      box-sizing: border-box;
    `;
    consoleWrapper.appendChild(output);

    const inputBlock = document.createElement('div');
    inputBlock.style.cssText = 'position: relative; width: calc(100% - 20px);';
    consoleWrapper.appendChild(inputBlock);

    const suggestionsEl = document.createElement('div');
    suggestionsEl.className = 'console-suggestions';
    suggestionsEl.setAttribute('role', 'listbox');
    suggestionsEl.style.cssText = `
      display: none;
      position: absolute;
      left: 0;
      right: 0;
      bottom: 100%;
      max-height: 180px;
      overflow-y: auto;
      margin-bottom: 4px;
      background: #111;
      border: 1px solid #333;
      border-radius: 4px;
      font-family: monospace;
      font-size: 13px;
      box-sizing: border-box;
      z-index: 2;
    `;
    inputBlock.appendChild(suggestionsEl);

    const inputRow = document.createElement('div');
    inputRow.style.cssText = `
      position: relative;
      background: #222;
      border: 1px solid #333;
      border-radius: 4px;
    `;
    inputBlock.appendChild(inputRow);

    const ghost = document.createElement('div');
    ghost.style.cssText = `
      position: absolute;
      inset: 0;
      padding: 10px;
      font-size: 14px;
      line-height: 18px;
      font-family: monospace;
      color: #666;
      pointer-events: none;
      white-space: pre;
      overflow: hidden;
      box-sizing: border-box;
    `;
    const ghostTyped = document.createElement('span');
    ghostTyped.style.visibility = 'hidden';
    const ghostSuffixEl = document.createElement('span');
    ghostSuffixEl.className = 'console-ghost-suffix';
    ghost.append(ghostTyped, ghostSuffixEl);
    inputRow.appendChild(ghost);

    const input = document.createElement('input');
    input.id = 'console-input';
    input.type = 'text';
    input.placeholder = 'Enter command (Up/Down to cycle)';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', 'console-suggestions');
    input.style.cssText = `
      position: relative;
      width: 100%;
      padding: 10px;
      background: transparent;
      color: #fff;
      border: none;
      border-radius: 4px;
      font-size: 14px;
      line-height: 18px;
      font-family: monospace;
      box-sizing: border-box;
      outline: none;
    `;
    inputRow.appendChild(input);

    suggestionsEl.id = 'console-suggestions';

    // Command logic
    const history: string[] = [];
    let historyIndex = -1;
    let suggestionActiveIndex = 0;
    let filterText = '';
    let completion: ConsoleCompletion = {
      suggestions: [],
      activeIndex: 0,
      ghostSuffix: '',
      hint: '',
    };

    const listenerOptions = { signal: this.abortController.signal };

    const paintCompletion = () => {
      const caretAtEnd = input.selectionStart === input.value.length
        && input.selectionEnd === input.value.length;
      ghostTyped.textContent = input.value;
      ghostSuffixEl.textContent = caretAtEnd && input.value === filterText ? completion.ghostSuffix : '';

      input.setAttribute('aria-expanded', completion.suggestions.length > 0 ? 'true' : 'false');

      suggestionsEl.replaceChildren();
      if (completion.suggestions.length === 0) {
        suggestionsEl.style.display = 'none';
        return;
      }

      suggestionsEl.style.display = 'block';
      completion.suggestions.forEach((suggestion, index) => {
        const item = document.createElement('div');
        item.className = 'console-suggestion';
        item.setAttribute('role', 'option');
        item.dataset.index = String(index);
        item.style.cssText = `
          display: flex;
          gap: 12px;
          padding: 4px 10px;
          cursor: pointer;
          white-space: nowrap;
          background: ${index === completion.activeIndex ? '#1c3320' : 'transparent'};
        `;
        if (index === completion.activeIndex) {
          item.classList.add('is-active');
          item.setAttribute('aria-selected', 'true');
        } else {
          item.setAttribute('aria-selected', 'false');
        }

        const label = document.createElement('span');
        label.className = 'console-suggestion-label';
        label.textContent = suggestion.label;
        label.style.cssText = 'color: #81c784; flex-shrink: 0;';

        const detail = document.createElement('span');
        detail.textContent = suggestion.detail;
        detail.style.cssText = 'color: #8a8a8a; overflow: hidden; text-overflow: ellipsis; min-width: 0;';

        item.append(label, detail);
        suggestionsEl.appendChild(item);
      });

      const activeEl = suggestionsEl.querySelector('.is-active');
      if (activeEl instanceof HTMLElement) {
        const top = activeEl.offsetTop;
        const bottom = top + activeEl.offsetHeight;
        if (top < suggestionsEl.scrollTop) {
          suggestionsEl.scrollTop = top;
        } else if (bottom > suggestionsEl.scrollTop + suggestionsEl.clientHeight) {
          suggestionsEl.scrollTop = bottom - suggestionsEl.clientHeight;
        }
      }
    };

    const refreshSuggestions = (resetIndex: boolean, preserveActiveIndex = false) => {
      if (resetIndex) {
        suggestionActiveIndex = 0;
      }
      completion = queryConsoleSuggestions(filterText, this.collectCommandEntries(), {
        activeIndex: suggestionActiveIndex,
        argumentValues: this.argumentValuesForInput(filterText),
        argumentChoices: this.argumentChoicesForInput(filterText),
        preserveActiveIndex,
      });
      suggestionActiveIndex = completion.activeIndex;
      paintCompletion();
    };

    const rememberInput = (value: string) => {
      input.value = value;
      input.setSelectionRange(value.length, value.length);
    };

    const recallHistory = (value: string) => {
      rememberInput(value);
      filterText = value;
      refreshSuggestions(true);
    };

    const acceptSuggestion = (suggestion: ConsoleCompletion['suggestions'][number]) => {
      const value = suggestion.appendSpace ? `${suggestion.text} ` : suggestion.text;
      rememberInput(value);
      filterText = value;
      refreshSuggestions(true);
    };

    const acceptActiveSuggestion = (): boolean => {
      const caretAtEnd = input.selectionStart === input.value.length
        && input.selectionEnd === input.value.length;
      if (!caretAtEnd) {
        return false;
      }

      const active = completion.suggestions[completion.activeIndex];
      if (active) {
        acceptSuggestion(active);
        return true;
      }

      if (completion.ghostSuffix.length > 0 && input.value === filterText) {
        const value = input.value + completion.ghostSuffix;
        rememberInput(value);
        filterText = value;
        refreshSuggestions(true);
        return true;
      }

      return false;
    };

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        acceptActiveSuggestion();
        return;
      }

      if (e.key === 'ArrowRight'
        && input.selectionStart === input.value.length
        && completion.ghostSuffix.length > 0
        && input.value === filterText) {
        e.preventDefault();
        const active = completion.suggestions[completion.activeIndex];
        if (active) {
          rememberInput(active.text);
          filterText = active.text;
          refreshSuggestions(true);
        }
        return;
      }

      if (e.key === 'Enter') {
        const cmd = input.value.trim();
        if (cmd) {
          logCommand(cmd);
          executeCommand(cmd);
          history.push(cmd);
          historyIndex = history.length;
          rememberInput('');
          filterText = '';
          refreshSuggestions(true);
        }
        return;
      }

      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        if (completion.suggestions.length > 1) {
          const cycled = cycleConsoleSuggestion(completion, e.key === 'ArrowDown' ? 1 : -1);
          if (!cycled) {
            return;
          }
          suggestionActiveIndex = cycled.activeIndex;
          rememberInput(cycled.value);
          refreshSuggestions(false, true);
          return;
        }

        if (e.key === 'ArrowUp') {
          if (historyIndex > 0) {
            historyIndex -= 1;
            recallHistory(history[historyIndex]);
          }
          return;
        }

        if (historyIndex < history.length - 1) {
          historyIndex += 1;
          recallHistory(history[historyIndex]);
        } else {
          historyIndex = history.length;
          recallHistory('');
        }
      }
    }, listenerOptions);

    input.addEventListener('input', () => {
      filterText = input.value;
      refreshSuggestions(true);
    }, listenerOptions);

    input.addEventListener('keyup', () => {
      paintCompletion();
    }, listenerOptions);

    input.addEventListener('click', () => {
      paintCompletion();
    }, listenerOptions);

    input.addEventListener('focus', () => {
      inputRow.style.borderColor = '#4fc3f7';
    }, listenerOptions);

    input.addEventListener('blur', () => {
      inputRow.style.borderColor = '#333';
    }, listenerOptions);

    suggestionsEl.addEventListener('mousedown', (e) => {
      const target = e.target instanceof HTMLElement ? e.target : null;
      const item = target?.closest('.console-suggestion');
      if (!(item instanceof HTMLElement)) {
        return;
      }
      e.preventDefault();
      const index = Number(item.dataset.index);
      const suggestion = completion.suggestions[index];
      if (!suggestion) {
        return;
      }
      acceptSuggestion(suggestion);
      input.focus();
    }, listenerOptions);

    function logCommand(cmd: string) {
      const line = document.createElement('div');
      line.textContent = '> ' + cmd;
      output.appendChild(line);
      output.scrollTop = output.scrollHeight;
    }

    const executeCommand = (cmd: string) => {
      let response: string | undefined;

      const args = cmd.split(' ');
      const commandName = args.shift()?.toLowerCase() ?? '';
      if (!commandName) {
        return;
      }

      // First, try to find decorator-registered commands
      let handled = this.handlers.some(handler => {
        const commands = handler.constructor[CONSOLE_COMMANDS_SYMBOL] as Map<string, ConsoleCommandInfo>;
        if (commands && commands.has(commandName)) {
          const commandInfo = commands.get(commandName)!;
          response = commandInfo.method.call(handler, ...args);
          return true;
        }
        return false;
      });

      if (!handled) {
        // Try console variable handlers for dynamic commands
        for (const handler of this.handlers) {
          if (handler.handleDynamicCommand && typeof handler.handleDynamicCommand === 'function') {
            const dynamicResponse = handler.handleDynamicCommand(commandName, args);
            if (dynamicResponse !== null) {
              response = dynamicResponse;
              handled = true;
              break;
            }
          }
        }
      }

      if (!handled) {
        switch (cmd) {
          case 'help':
            this.openHelpPage();
            response = 'Help page opened in new tab';
            break;
          case 'clear':
            output.innerHTML = '';
            return;
          case 'version':
            response = 'Console UI v1.0';
            break;
          default:
            response = `Unknown command: ${cmd}`;
        }
      }

      if (response) {
        const resLine = document.createElement('div');
        resLine.textContent = response;
        output.appendChild(resLine);
        output.scrollTop = output.scrollHeight;
      }
    };

    // Store the executeCommand function reference
    this.executeCommand = executeCommand;

    parent.appendChild(container);
    return { container, consoleWrapper };
  }

  private collectCommandEntries(): ConsoleCommandEntry[] {
    const byName = new Map<string, ConsoleCommandEntry>();
    for (const command of BUILTIN_CONSOLE_COMMANDS) {
      byName.set(command.name, command);
    }

    for (const handler of this.handlers) {
      const commands = handler.constructor[CONSOLE_COMMANDS_SYMBOL] as Map<string, ConsoleCommandInfo> | undefined;
      if (commands) {
        for (const [name, info] of commands) {
          byName.set(name, { name: info.name, description: info.description });
        }
      }

      if (typeof handler.getDynamicCommandEntries === 'function') {
        const entries = handler.getDynamicCommandEntries() as ConsoleCommandEntry[];
        for (const entry of entries) {
          const key = entry.name.toLowerCase();
          if (!byName.has(key)) {
            byName.set(key, entry);
          }
        }
      }
    }

    return Array.from(byName.values());
  }

  private argumentValuesForInput(input: string): string[] {
    const token = this.commandTokenForArgumentCompletion(input);
    return token ? this.argumentValuesFor(token) : [];
  }

  /**
   * Command whose arguments are being completed: after `cmd `, or a unique prefix / exact `cmd` with no trailing text.
   */
  private commandTokenForArgumentCompletion(input: string): string | null {
    const trimmed = input.trimStart();
    const token = /^(\S+)/.exec(trimmed)?.[1];
    if (!token) {
      return null;
    }
    const afterToken = trimmed.slice(token.length);
    const entries = this.collectCommandEntries();
    if (/^\s/.test(afterToken)) {
      return entries.some(entry => entry.name.toLowerCase() === token.toLowerCase()) ? token : null;
    }
    if (afterToken.length > 0) {
      return null;
    }
    const resolved = resolveUniqueCommandForPrefix(token, entries);
    return resolved?.name ?? null;
  }

  private argumentValuesFor(commandName: string): string[] {
    const values: string[] = [];
    for (const handler of this.handlers) {
      if (typeof handler.getDynamicArgumentValues !== 'function') {
        continue;
      }
      const extra = handler.getDynamicArgumentValues(commandName) as readonly string[] | null;
      if (extra) {
        values.push(...extra);
      }
    }
    return values;
  }

  private argumentChoicesForInput(input: string): ConsoleArgumentChoice[] {
    const token = this.commandTokenForArgumentCompletion(input);
    return token ? this.argumentChoicesFor(token) : [];
  }

  private argumentChoicesFor(commandName: string): ConsoleArgumentChoice[] {
    const choices: ConsoleArgumentChoice[] = [];
    for (const handler of this.handlers) {
      if (typeof handler.getDynamicArgumentSuggestions !== 'function') {
        continue;
      }
      const extra = handler.getDynamicArgumentSuggestions(commandName) as readonly ConsoleArgumentChoice[] | null;
      if (extra) {
        choices.push(...extra);
      }
    }
    return choices;
  }

  private toggleConsole(): void {
    if (!this.container) {
      // const dom = this.inputManager!.options.rendererDomElement;
      const parent = this.inputManager!.options.world.deref()!.options.gameContainer;
      if (!parent) {
        logger.warn('[ConsoleManager] Cannot create console in headless mode');
        return;
      }
      const { container, consoleWrapper } = this.createConsole(parent);
      this.container = container;
      this.consoleWrapper = consoleWrapper;
    }
    this.isConsoleVisible = !this.isConsoleVisible;
    this.consoleWrapper!.style.display = this.isConsoleVisible ? 'block' : 'none';
    if (this.focusTimer !== null) {
      clearTimeout(this.focusTimer);
      this.focusTimer = null;
    }
    if (this.isConsoleVisible) {
      if (document.exitPointerLock) {
        document.exitPointerLock();
      }
      this.focusTimer = setTimeout(() => {
        this.focusTimer = null;
        const inputField = this.container?.querySelector('#console-input');
        if (inputField?.tagName === 'INPUT') {
          const field = inputField as HTMLInputElement;
          field.focus();
          field.value = '';
          field.dispatchEvent(new Event('input'));
        }
      }, 100);
    }
  }
}
