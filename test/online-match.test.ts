/**
 * Online match rules (src/game/online-match.ts): which scene a dedicated server opens for a
 * matchmaking key, the text shown while searching and on errors, and the connection watchdog
 * that counts a silent server as lost and recovers when messages resume.
 */
import QUnit from 'qunit';

import { CONNECTION_LOST_AFTER_SEC } from '../src/const.js';
import {
  ARENA_MAP,
  DEATHMATCH_MATCH_TYPE,
  ONLINE_ARENA_SCENE,
  isConnectionLost,
  sceneForMatch,
  searchErrorText,
  searchStatusText,
  watchConnection,
} from '../src/game/online-match.js';

QUnit.module('sceneForMatch', () => {
  QUnit.test('arena deathmatch opens the online arena', (assert) => {
    assert.strictEqual(
      sceneForMatch({ map: ARENA_MAP, matchType: DEATHMATCH_MATCH_TYPE }),
      ONLINE_ARENA_SCENE,
    );
  });

  QUnit.test('no key keeps the booted scene', (assert) => {
    assert.strictEqual(sceneForMatch({ map: '', matchType: '' }), null);
  });

  QUnit.test('unknown or partial keys keep the booted scene', (assert) => {
    assert.strictEqual(sceneForMatch({ map: 'nowhere', matchType: DEATHMATCH_MATCH_TYPE }), null);
    assert.strictEqual(sceneForMatch({ map: ARENA_MAP, matchType: '' }), null);
    assert.strictEqual(sceneForMatch({ map: 'Arena', matchType: DEATHMATCH_MATCH_TYPE }), null, 'case-sensitive');
  });
});

QUnit.module('searchStatusText', () => {
  QUnit.test('maps ticket statuses to one line', (assert) => {
    assert.strictEqual(searchStatusText('QUEUED'), 'Searching for players…');
    assert.strictEqual(searchStatusText('SEARCHING'), 'Searching for players…');
    assert.strictEqual(searchStatusText('PLACING'), 'Match found. Joining…');
    assert.strictEqual(searchStatusText('TIMED_OUT'), 'No match found in time.');
    assert.strictEqual(searchStatusText('SOMETHING_NEW'), 'Searching…', 'unknown statuses stay neutral');
  });
});

QUnit.module('searchErrorText', () => {
  QUnit.test('no matchmaking client (editor / local)', (assert) => {
    assert.ok(searchErrorText('Matchmaking requires a client').includes('published game'));
  });

  QUnit.test('timeouts and anything else get fixed sentences', (assert) => {
    assert.strictEqual(searchErrorText('Ticket timed out'), 'No match found in time. Try again.');
    assert.strictEqual(
      searchErrorText('Placement failed (422): <script>'),
      'Could not join a match. Try again.',
      'raw server text never reaches the screen',
    );
  });
});

QUnit.module('connection watchdog', () => {
  QUnit.test('steady traffic is never lost', (assert) => {
    let watch = watchConnection(null, 0, 0);
    for (let t = 1; t <= 60; t++) {
      watch = watchConnection(watch, t * 30, t);
      assert.false(isConnectionLost(watch, t));
    }
  });

  QUnit.test('silence for the timeout counts as lost', (assert) => {
    let watch = watchConnection(null, 100, 5);
    watch = watchConnection(watch, 100, 5 + CONNECTION_LOST_AFTER_SEC - 0.1);
    assert.false(isConnectionLost(watch, 5 + CONNECTION_LOST_AFTER_SEC - 0.1), 'just under the timeout');
    watch = watchConnection(watch, 100, 5 + CONNECTION_LOST_AFTER_SEC);
    assert.true(isConnectionLost(watch, 5 + CONNECTION_LOST_AFTER_SEC));
  });

  QUnit.test('messages after a silence clear it (reconnect)', (assert) => {
    let watch = watchConnection(null, 10, 0);
    watch = watchConnection(watch, 10, 20);
    assert.true(isConnectionLost(watch, 20));
    watch = watchConnection(watch, 11, 21);
    assert.false(isConnectionLost(watch, 21));
  });

  QUnit.test('a count reset (new session) counts as progress', (assert) => {
    let watch = watchConnection(null, 500, 0);
    watch = watchConnection(watch, 3, 9);
    assert.strictEqual(watch.lastProgressSec, 9);
  });

  QUnit.test('a custom timeout is honoured', (assert) => {
    const watch = watchConnection(null, 1, 0);
    assert.false(isConnectionLost(watch, 2, 3));
    assert.true(isConnectionLost(watch, 3, 3));
  });
});
