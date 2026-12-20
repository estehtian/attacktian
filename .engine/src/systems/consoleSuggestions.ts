/**
 * Pure completion logic for the developer console input: ranks command names, then argument choices, for the text
 * typed so far. Driven by `ConsoleManager`, which supplies the command list and any dynamic argument values.
 *
 * @gotcha Choices parsed from a description need the exact clause "(usage: name <a|b>)" (or a single bare word);
 * a placeholder such as "<value>" yields none, and `acceptsArgument` only adds the trailing space.
 * @gotcha Substring matching on command names only applies for tokens of 2+ characters and only when no name
 * starts with the token; results are capped at 40.
 *
 * @module
 */

export interface ConsoleCommandEntry {
  name: string;
  description: string;
  /** When true, the command takes a value even if the description has no usage clause. */
  acceptsArgument?: boolean;
}

export interface ConsoleSuggestion {
  /** Text written into the input when the suggestion is accepted. */
  text: string;
  /** Primary label in the suggestion list. */
  label: string;
  /** Description or usage shown as the hint and the list detail. */
  detail: string;
  /**
   * When this is the only match and the input already equals `text`,
   * accepting it inserts a trailing space so argument completion can start.
   */
  appendSpace: boolean;
}

export interface ConsoleCompletion {
  suggestions: ConsoleSuggestion[];
  activeIndex: number;
  /** Characters drawn after the input when it is a case-insensitive prefix of the active suggestion. */
  ghostSuffix: string;
  /** Description or usage for the active suggestion. Empty when nothing matches. */
  hint: string;
}

/** One completable argument value with its own hint text. */
export interface ConsoleArgumentChoice {
  value: string;
  detail: string;
}

export interface ConsoleSuggestionQuery {
  activeIndex?: number;
  /** Extra argument tokens for the command being completed (for example console variable names). */
  argumentValues?: readonly string[];
  /** Argument values with per-choice descriptions (override {@link argumentValues} for the same token). */
  argumentChoices?: readonly ConsoleArgumentChoice[];
  /** Keep `activeIndex` when the query text exactly matches a different suggestion. */
  preserveActiveIndex?: boolean;
}

const MAX_SUGGESTIONS = 40;

/**
 * Match `input` against known commands.
 * A trailing space completes the first argument. An argument that exactly matches a choice
 * keeps the other choices visible so Up and Down can cycle them.
 */
export function queryConsoleSuggestions(
  input: string,
  commands: readonly ConsoleCommandEntry[],
  query: ConsoleSuggestionQuery = {},
): ConsoleCompletion {
  if (input.trim().length === 0) {
    return emptyCompletion();
  }

  const commandMatch = /^(\S*)([\s\S]*)$/.exec(input);
  if (!commandMatch) {
    return emptyCompletion();
  }

  const commandToken = commandMatch[1];
  const rest = commandMatch[2];
  const inArguments = rest.length > 0 && /\s/.test(rest[0]);
  const activeIndex = query.activeIndex ?? 0;
  const preserveActiveIndex = query.preserveActiveIndex === true;
  const argumentValues = query.argumentValues ?? [];
  const argumentChoices = query.argumentChoices ?? [];

  if (!inArguments) {
    const soleCommand = resolveUniqueCommandForPrefix(commandToken, commands);
    if (soleCommand && mergeArgumentChoices(soleCommand, argumentValues, argumentChoices).length > 0) {
      return completeCommandArgument(
        input,
        soleCommand,
        ' ',
        argumentValues,
        argumentChoices,
        activeIndex,
        preserveActiveIndex,
      );
    }
    return completeCommandName(input, commandToken, commands, activeIndex, preserveActiveIndex);
  }

  const command = findCommand(commands, commandToken);
  if (!command) {
    return emptyCompletion();
  }

  return completeCommandArgument(
    input,
    command,
    rest,
    argumentValues,
    argumentChoices,
    activeIndex,
    preserveActiveIndex,
  );
}

/**
 * Move to the next or previous suggestion. Direction `1` is down, `-1` is up. The list wraps.
 *
 * @returns The selected suggestion text and index, or null when the list is empty
 */
export function cycleConsoleSuggestion(
  completion: ConsoleCompletion,
  direction: 1 | -1,
): { value: string; activeIndex: number } | null {
  const { suggestions } = completion;
  if (suggestions.length === 0) {
    return null;
  }

  const count = suggestions.length;
  const index = (clampIndex(completion.activeIndex, count) + direction + count) % count;
  return { value: suggestions[index].text, activeIndex: index };
}

function completeCommandName(
  input: string,
  token: string,
  commands: readonly ConsoleCommandEntry[],
  activeIndex: number,
  preserveActiveIndex: boolean,
): ConsoleCompletion {
  const prefix = token.toLowerCase();
  const startsWith: ConsoleCommandEntry[] = [];
  const contains: ConsoleCommandEntry[] = [];

  for (const command of commands) {
    const name = command.name.toLowerCase();
    if (name.startsWith(prefix)) {
      startsWith.push(command);
    } else if (prefix.length >= 2 && name.includes(prefix)) {
      contains.push(command);
    }
  }

  startsWith.sort(compareCommandNames);
  contains.sort(compareCommandNames);
  // Substring matches only when nothing starts with the token, so one letter does not list every command.
  const ranked = (startsWith.length > 0 ? startsWith : contains).slice(0, MAX_SUGGESTIONS);
  if (ranked.length === 0) {
    return emptyCompletion();
  }

  const suggestions = ranked.map(command => ({
    text: command.name,
    label: command.name,
    detail: command.description,
    appendSpace: commandAcceptsArgument(command),
  }));

  const index = resolveActiveIndex(input, suggestions, activeIndex, preserveActiveIndex);
  const active = suggestions[index];
  return {
    suggestions,
    activeIndex: index,
    ghostSuffix: ghostSuffixFor(input, active.text),
    hint: active.detail,
  };
}

function completeCommandArgument(
  input: string,
  command: ConsoleCommandEntry,
  rest: string,
  argumentValues: readonly string[],
  argumentChoices: readonly ConsoleArgumentChoice[],
  activeIndex: number,
  preserveActiveIndex: boolean,
): ConsoleCompletion {
  const argToken = rest.trimStart();
  if (/\s/.test(argToken)) {
    return emptyCompletion(command.description);
  }

  const choices = mergeArgumentChoices(command, argumentValues, argumentChoices);
  if (choices.length === 0) {
    return emptyCompletion(command.description);
  }

  const prefix = argToken.toLowerCase();
  const exactIndex = choices.findIndex(choice => choice.value.toLowerCase() === prefix);
  const filtered = exactIndex >= 0
    ? choices
    : choices.filter(choice => choice.value.toLowerCase().startsWith(prefix));

  if (filtered.length === 0) {
    return emptyCompletion(command.description);
  }

  let visible = filtered.slice(0, MAX_SUGGESTIONS);
  if (exactIndex >= 0 && !visible.some(choice => choice.value.toLowerCase() === prefix)) {
    visible = [...visible.slice(0, MAX_SUGGESTIONS - 1), choices[exactIndex]];
  }

  const suggestions = visible.map(choice => {
    const text = `${command.name} ${choice.value}`;
    return {
      text,
      label: text,
      detail: choice.detail,
      appendSpace: false,
    };
  });

  const index = resolveActiveIndex(input, suggestions, activeIndex, preserveActiveIndex);
  const active = suggestions[index];
  return {
    suggestions,
    activeIndex: index,
    ghostSuffix: ghostSuffixFor(input, active.text),
    hint: active.detail,
  };
}

/**
 * Static usage choices plus dynamic argument values/suggestions for a command.
 */
export function getCommandArgumentChoices(
  command: ConsoleCommandEntry,
  argumentValues: readonly string[] = [],
  argumentChoices: readonly ConsoleArgumentChoice[] = [],
): ConsoleArgumentChoice[] {
  return mergeArgumentChoices(command, argumentValues, argumentChoices);
}

function mergeArgumentChoices(
  command: ConsoleCommandEntry,
  argumentValues: readonly string[],
  argumentChoices: readonly ConsoleArgumentChoice[],
): ConsoleArgumentChoice[] {
  const byKey = new Map<string, ConsoleArgumentChoice>();
  const add = (choice: ConsoleArgumentChoice) => {
    const key = choice.value.toLowerCase();
    if (key.length === 0) {
      return;
    }
    byKey.set(key, choice);
  };

  for (const value of parseUsageArgumentChoices(command.description) ?? []) {
    add({ value, detail: value });
  }
  for (const value of argumentValues) {
    add({ value, detail: value });
  }
  for (const choice of argumentChoices) {
    add(choice);
  }
  return Array.from(byKey.values());
}

function parseUsageArgumentChoices(description: string): string[] | null {
  const usage = description.match(/\(usage:\s*([^)]+)\)/i);
  if (!usage) {
    return null;
  }

  const tokens = usage[1].trim().split(/\s+/);
  if (tokens.length < 2) {
    return null;
  }

  const argument = tokens.slice(1).join(' ');
  const wrapped = argument.match(/^[<[]\s*([^>\]]+?)\s*[>\]]$/);
  if (wrapped) {
    if (!wrapped[1].includes('|')) {
      return null;
    }
    const choices = wrapped[1].split('|').map(part => part.trim()).filter(part => part.length > 0);
    return choices.length > 0 ? choices : null;
  }

  if (/^[A-Za-z0-9_.-]+$/.test(argument)) {
    return [argument];
  }

  return null;
}

function commandAcceptsArgument(command: ConsoleCommandEntry): boolean {
  if (command.acceptsArgument === true) {
    return true;
  }
  const usage = command.description.match(/\(usage:\s*([^)]+)\)/i);
  if (!usage) {
    return false;
  }
  return usage[1].trim().split(/\s+/).length >= 2;
}

function findCommand(
  commands: readonly ConsoleCommandEntry[],
  name: string,
): ConsoleCommandEntry | undefined {
  const key = name.toLowerCase();
  return commands.find(command => command.name.toLowerCase() === key);
}

/**
 * When the token uniquely identifies one command (prefix or exact among several prefix matches),
 * returns that command so argument completion can run before a trailing space.
 */
export function resolveUniqueCommandForPrefix(
  token: string,
  commands: readonly ConsoleCommandEntry[],
): ConsoleCommandEntry | undefined {
  if (token.length === 0) {
    return undefined;
  }

  const prefix = token.toLowerCase();
  const startsWith: ConsoleCommandEntry[] = [];
  const contains: ConsoleCommandEntry[] = [];

  for (const command of commands) {
    const name = command.name.toLowerCase();
    if (name.startsWith(prefix)) {
      startsWith.push(command);
    } else if (prefix.length >= 2 && name.includes(prefix)) {
      contains.push(command);
    }
  }

  startsWith.sort(compareCommandNames);
  contains.sort(compareCommandNames);
  const ranked = startsWith.length > 0 ? startsWith : contains;
  if (ranked.length === 1) {
    return ranked[0];
  }
  if (ranked.length > 1) {
    return ranked.find(command => command.name.toLowerCase() === prefix);
  }
  return undefined;
}

function compareCommandNames(a: ConsoleCommandEntry, b: ConsoleCommandEntry): number {
  return a.name.localeCompare(b.name);
}

function ghostSuffixFor(input: string, suggestionText: string): string {
  if (suggestionText.length <= input.length) {
    return '';
  }
  if (!suggestionText.toLowerCase().startsWith(input.toLowerCase())) {
    return '';
  }
  return suggestionText.slice(input.length);
}

function resolveActiveIndex(
  input: string,
  suggestions: readonly ConsoleSuggestion[],
  activeIndex: number,
  preserveActiveIndex: boolean,
): number {
  const index = clampIndex(activeIndex, suggestions.length);
  if (preserveActiveIndex) {
    return index;
  }
  const selected = suggestions[index];
  if (selected && selected.text.toLowerCase() === input.toLowerCase()) {
    return index;
  }
  const exact = suggestions.findIndex(suggestion => suggestion.text.toLowerCase() === input.toLowerCase());
  return exact >= 0 ? exact : index;
}

function clampIndex(index: number, length: number): number {
  if (length <= 0) {
    return 0;
  }
  if (!Number.isFinite(index) || index < 0) {
    return 0;
  }
  if (index >= length) {
    return length - 1;
  }
  return Math.floor(index);
}

function emptyCompletion(hint = ''): ConsoleCompletion {
  return {
    suggestions: [],
    activeIndex: 0,
    ghostSuffix: '',
    hint,
  };
}
