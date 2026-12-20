/**
 * Deathmatch rules (src/deathmatch/deathmatch-rules.ts): the server's match phase machine
 * (waiting, countdown, playing, results) under player joins and leaves, the kill limit and the
 * clock; the scoreboard ranking, the winner pick with its draws, and the banner line per phase.
 */
import QUnit from 'qunit';

import {
  INITIAL_MATCH_STATE,
  matchBannerText,
  pickWinner,
  rankPlayers,
  stepMatch,
  type MatchSettings,
  type MatchState,
} from '../src/deathmatch/deathmatch-rules.js';

const settings: MatchSettings = {
  minPlayers: 2,
  countdownSec: 5,
  timeLimitSec: 300,
  killLimit: 10,
  resultsSec: 10,
};

const tick = (playerCount: number, dtSec = 0.1, topKills = 0) => ({ dtSec, playerCount, topKills });

QUnit.module('stepMatch', () => {
  QUnit.test('waits until enough players, then counts down', (assert) => {
    let step = stepMatch({ ...INITIAL_MATCH_STATE }, tick(1), settings);
    assert.strictEqual(step.state.phase, 'waiting');
    assert.strictEqual(step.event, null);

    step = stepMatch(step.state, tick(2), settings);
    assert.deepEqual(step.state, { phase: 'countdown', timeLeftSec: 5 });
    assert.strictEqual(step.event, 'countdownStarted');
  });

  QUnit.test('countdown runs out into play, or cancels when a player leaves', (assert) => {
    const counting: MatchState = { phase: 'countdown', timeLeftSec: 0.05 };
    const started = stepMatch(counting, tick(2), settings);
    assert.deepEqual(started.state, { phase: 'playing', timeLeftSec: 300 });
    assert.strictEqual(started.event, 'matchStarted');

    const cancelled = stepMatch({ phase: 'countdown', timeLeftSec: 3 }, tick(1), settings);
    assert.strictEqual(cancelled.state.phase, 'waiting');
    assert.strictEqual(cancelled.event, 'countdownCancelled');
  });

  QUnit.test('play ends on the kill limit or the clock', (assert) => {
    const playing: MatchState = { phase: 'playing', timeLeftSec: 120 };

    const running = stepMatch(playing, tick(2, 1, 9), settings);
    assert.deepEqual(running.state, { phase: 'playing', timeLeftSec: 119 });
    assert.strictEqual(running.event, null);

    const byKills = stepMatch(playing, tick(2, 0.1, 10), settings);
    assert.deepEqual(byKills.state, { phase: 'results', timeLeftSec: 10 });
    assert.strictEqual(byKills.event, 'matchEnded');

    const byTime = stepMatch({ phase: 'playing', timeLeftSec: 0.05 }, tick(2), settings);
    assert.strictEqual(byTime.state.phase, 'results');
    assert.strictEqual(byTime.event, 'matchEnded');
  });

  QUnit.test('play aborts back to waiting below the minimum', (assert) => {
    const step = stepMatch({ phase: 'playing', timeLeftSec: 100 }, tick(1), settings);
    assert.strictEqual(step.state.phase, 'waiting');
    assert.strictEqual(step.event, 'matchAborted');
  });

  QUnit.test('results lead to the next countdown, or to waiting if players left', (assert) => {
    const holding = stepMatch({ phase: 'results', timeLeftSec: 5 }, tick(1, 1), settings);
    assert.deepEqual(holding.state, { phase: 'results', timeLeftSec: 4 }, 'results hold even below the minimum');

    const next = stepMatch({ phase: 'results', timeLeftSec: 0.05 }, tick(3), settings);
    assert.deepEqual(next.state, { phase: 'countdown', timeLeftSec: 5 });
    assert.strictEqual(next.event, 'countdownStarted');

    const empty = stepMatch({ phase: 'results', timeLeftSec: 0.05 }, tick(1), settings);
    assert.strictEqual(empty.state.phase, 'waiting');
    assert.strictEqual(empty.event, null);
  });

  QUnit.test('a negative tick never adds time', (assert) => {
    const step = stepMatch({ phase: 'playing', timeLeftSec: 10 }, tick(2, -5), settings);
    assert.strictEqual(step.state.timeLeftSec, 10);
  });
});

QUnit.module('rankPlayers', () => {
  QUnit.test('kills, then fewer deaths, then name', (assert) => {
    const ranked = rankPlayers([
      { name: 'Cleo', kills: 3, deaths: 2 },
      { name: 'Abe', kills: 5, deaths: 4 },
      { name: 'Bea', kills: 3, deaths: 1 },
      { name: 'Ana', kills: 3, deaths: 1 },
    ]);
    assert.deepEqual(ranked.map((p) => p.name), ['Abe', 'Ana', 'Bea', 'Cleo']);
  });

  QUnit.test('does not reorder the input', (assert) => {
    const input = [{ name: 'B', kills: 0, deaths: 0 }, { name: 'A', kills: 1, deaths: 0 }];
    rankPlayers(input);
    assert.strictEqual(input[0]?.name, 'B');
  });
});

QUnit.module('pickWinner', () => {
  QUnit.test('most kills wins; fewer deaths breaks a kill tie', (assert) => {
    assert.strictEqual(pickWinner([
      { name: 'Abe', kills: 2, deaths: 0 },
      { name: 'Zed', kills: 5, deaths: 3 },
    ])?.name, 'Zed');
    assert.strictEqual(pickWinner([
      { name: 'Abe', kills: 4, deaths: 2 },
      { name: 'Zed', kills: 4, deaths: 1 },
    ])?.name, 'Zed');
  });

  QUnit.test('nobody scored is a draw', (assert) => {
    assert.strictEqual(pickWinner([
      { name: 'Abe', kills: 0, deaths: 0 },
      { name: 'Zed', kills: 0, deaths: 2 },
    ]), null);
    assert.strictEqual(pickWinner([]), null);
  });

  QUnit.test('level on kills and deaths is a draw, whatever the names', (assert) => {
    assert.strictEqual(pickWinner([
      { name: 'Zed', kills: 4, deaths: 0 },
      { name: 'Abe', kills: 4, deaths: 0 },
      { name: 'Cleo', kills: 1, deaths: 0 },
    ]), null);
  });

  QUnit.test('a lone scorer wins', (assert) => {
    assert.strictEqual(pickWinner([{ name: 'Abe', kills: 1, deaths: 0 }])?.name, 'Abe');
  });
});

QUnit.module('matchBannerText', () => {
  const base = { playerCount: 1, minPlayers: 2, killLimit: 10 };

  QUnit.test('one line per phase', (assert) => {
    assert.strictEqual(
      matchBannerText({ ...base, phase: 'waiting', timeLeftSec: 0 }),
      'Waiting for players (1/2)',
    );
    assert.strictEqual(
      matchBannerText({ ...base, phase: 'countdown', timeLeftSec: 2.3 }),
      'Match starts in 3',
    );
    assert.strictEqual(
      matchBannerText({ ...base, phase: 'playing', timeLeftSec: 272.4 }),
      'First to 10 kills · 4:32',
    );
    assert.strictEqual(
      matchBannerText({ ...base, phase: 'results', timeLeftSec: 9.1 }),
      'Next match in 10',
    );
  });
});
