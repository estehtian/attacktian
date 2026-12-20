/**
 * Pure HTML builder for the standalone developer-console command reference opened by the console's help command.
 * Takes command entries with their argument choices and returns one self-contained document string.
 *
 * @see ConsoleManager - builds the command list and opens the page.
 *
 * @module
 */

import { escapeHtml } from '../utils/escapeHtml.js';

import type { ConsoleArgumentChoice } from './consoleSuggestions.js';

export interface ConsoleHelpCommand {
  name: string;
  description: string;
  arguments: readonly ConsoleArgumentChoice[];
}

/**
 * Build the standalone help page opened by the `help` console command.
 */
export function buildConsoleHelpPageHtml(commands: readonly ConsoleHelpCommand[]): string {
  const sorted = [...commands].sort((a, b) => a.name.localeCompare(b.name));
  const commandsHtml = sorted.map(renderHelpCommand).join('');
  const generatedAt = escapeHtml(new Date().toLocaleString());

  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Genesys Console Commands</title>
    <style>
        body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
            line-height: 1.6;
            max-width: 1200px;
            margin: 0 auto;
            padding: 20px;
            background: #1a1a1a;
            color: #e0e0e0;
        }
        .header {
            text-align: center;
            margin-bottom: 24px;
            padding: 20px;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            border-radius: 12px;
        }
        h1 {
            margin: 0;
            font-size: 2.5em;
            font-weight: 700;
        }
        .subtitle {
            margin: 10px 0 0 0;
            opacity: 0.9;
            font-size: 1.1em;
        }
        .toolbar {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 12px 20px;
            margin-bottom: 20px;
            padding: 16px 20px;
            background: #2a2a2a;
            border-radius: 12px;
            box-shadow: 0 4px 6px rgba(0, 0, 0, 0.3);
        }
        .toolbar label {
            font-weight: 600;
            color: #b0bec5;
            white-space: nowrap;
        }
        #command-filter {
            flex: 1 1 280px;
            min-width: 200px;
            padding: 10px 14px;
            font-size: 1em;
            border: 1px solid #444;
            border-radius: 8px;
            background: #1e1e1e;
            color: #e0e0e0;
        }
        #command-filter:focus {
            outline: none;
            border-color: #4fc3f7;
            box-shadow: 0 0 0 2px rgba(79, 195, 247, 0.25);
        }
        .filter-status {
            font-size: 0.9em;
            color: #90a4ae;
            white-space: nowrap;
        }
        .commands-container {
            margin-bottom: 40px;
            background: #2a2a2a;
            border-radius: 12px;
            padding: 25px;
            box-shadow: 0 4px 6px rgba(0, 0, 0, 0.3);
        }
        .command-grid {
            display: flex;
            flex-direction: column;
            gap: 12px;
        }
        .command {
            background: #333;
            border-radius: 8px;
            padding: 20px;
            border-left: 4px solid #4fc3f7;
            transition: transform 0.2s ease, box-shadow 0.2s ease;
        }
        .command:hover {
            transform: translateY(-2px);
            box-shadow: 0 6px 12px rgba(79, 195, 247, 0.2);
        }
        .command.is-hidden {
            display: none;
        }
        .command-name {
            font-family: 'Monaco', 'Menlo', 'Ubuntu Mono', monospace;
            font-size: 1.2em;
            font-weight: bold;
            color: #81c784;
            margin-bottom: 8px;
        }
        .command-description {
            color: #b0b0b0;
            font-size: 0.95em;
            line-height: 1.5;
        }
        .command-arguments {
            margin-top: 14px;
            padding-top: 12px;
            border-top: 1px solid #444;
        }
        .command-arguments-label {
            font-size: 0.75em;
            font-weight: 700;
            letter-spacing: 0.06em;
            text-transform: uppercase;
            color: #90a4ae;
            margin-bottom: 8px;
        }
        .argument-list {
            list-style: none;
            margin: 0;
            padding: 0;
            display: flex;
            flex-direction: column;
            gap: 6px;
        }
        .argument-list li {
            display: flex;
            flex-wrap: wrap;
            align-items: baseline;
            gap: 8px;
            font-size: 0.9em;
        }
        .argument-value {
            font-family: 'Monaco', 'Menlo', 'Ubuntu Mono', monospace;
            background: #1e1e1e;
            color: #ffcc80;
            padding: 2px 6px;
            border-radius: 4px;
            font-size: 0.9em;
        }
        .argument-detail {
            color: #9e9e9e;
        }
        .no-results {
            display: none;
            text-align: center;
            padding: 40px 20px;
            color: #90a4ae;
        }
        .no-results.is-visible {
            display: block;
        }
    </style>
</head>
<body>
    <div class="header">
        <h1>🎮 Genesys Console Commands</h1>
        <p class="subtitle">Interactive developer console reference</p>
    </div>

    <div class="toolbar">
        <label for="command-filter">Search</label>
        <input type="search" id="command-filter" placeholder="Filter by command name, description, or argument…" autocomplete="off" spellcheck="false" />
        <span class="filter-status" id="filter-status" aria-live="polite"></span>
    </div>

    <div class="commands-container">
        <div class="command-grid" id="command-grid">
            ${commandsHtml}
        </div>
        <p class="no-results" id="no-results">No commands match your filter.</p>
    </div>

    <div style="text-align: center; margin-top: 40px; opacity: 0.6;">
        <p>Generated at ${generatedAt}</p>
    </div>
    <script>
(function () {
  var filterInput = document.getElementById('command-filter');
  var statusEl = document.getElementById('filter-status');
  var noResults = document.getElementById('no-results');
  var cards = Array.prototype.slice.call(document.querySelectorAll('.command'));
  var total = cards.length;

  function updateFilter() {
    var query = (filterInput && filterInput.value ? filterInput.value : '').trim().toLowerCase();
    var visible = 0;
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      var haystack = card.getAttribute('data-search') || '';
      var show = query.length === 0 || haystack.indexOf(query) !== -1;
      if (show) {
        card.classList.remove('is-hidden');
        visible++;
      } else {
        card.classList.add('is-hidden');
      }
    }
    if (statusEl) {
      statusEl.textContent = query.length === 0
        ? total + ' command' + (total === 1 ? '' : 's')
        : visible + ' of ' + total + ' shown';
    }
    if (noResults) {
      if (visible === 0 && query.length > 0) {
        noResults.classList.add('is-visible');
      } else {
        noResults.classList.remove('is-visible');
      }
    }
  }

  if (filterInput) {
    filterInput.addEventListener('input', updateFilter);
    filterInput.addEventListener('search', updateFilter);
  }
  updateFilter();
})();
    </script>
</body>
</html>`;
}

function renderHelpCommand(command: ConsoleHelpCommand): string {
  const searchParts = [
    command.name,
    command.description,
    ...command.arguments.flatMap(choice => [choice.value, choice.detail]),
  ];
  const dataSearch = escapeHtml(searchParts.join(' ').toLowerCase());

  const argumentsHtml = command.arguments.length > 0
    ? `<div class="command-arguments">
        <div class="command-arguments-label">Arguments</div>
        <ul class="argument-list">
          ${command.arguments.map(renderArgumentChoice).join('')}
        </ul>
      </div>`
    : '';

  return `<article class="command" data-search="${dataSearch}">
        <div class="command-name">${escapeHtml(command.name)}</div>
        <div class="command-description">${escapeHtml(command.description)}</div>
        ${argumentsHtml}
      </article>`;
}

function renderArgumentChoice(choice: ConsoleArgumentChoice): string {
  const detail = choice.detail === choice.value
    ? ''
    : `<span class="argument-detail">${escapeHtml(choice.detail)}</span>`;
  return `<li><code class="argument-value">${escapeHtml(choice.value)}</code>${detail}</li>`;
}
