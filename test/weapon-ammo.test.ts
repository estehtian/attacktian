/**
 * Magazine-and-reserve ammo (src/weapons/weapon-ammo.ts): grants stop at the cap,
 * a reload draws only what fits and what the reserve holds, and a pickup fills the reserve
 * first and the magazine only when the reserve is full.
 */
import QUnit from 'qunit';

import {
  canStartReload,
  grantInto,
  LoadoutAmmo,
  pickupGrant,
  reloadDraw,
  type AmmoHost,
} from '../src/weapons/weapon-ammo.js';

/** A weapon stand-in with no world, so `startReload` never starts a timer. */
function fakeHost(loaded: number, capacity: number, reserveMax: number): AmmoHost & { rounds: number; changes: number } {
  const host = {
    rounds: loaded,
    changes: 0,
    getWorld: () => null,
    loaded: () => host.rounds,
    setLoaded: (rounds: number) => { host.rounds = rounds; },
    capacity: () => capacity,
    reserveMax: () => reserveMax,
    reloadTime: () => 1,
    setReloading: () => {},
    changed: () => { host.changes++; },
  };
  return host;
}

QUnit.module('weapon ammo', () => {
  QUnit.test('grantInto stops at the cap', (assert) => {
    assert.equal(grantInto(80, 90, 30), 10);
    assert.equal(grantInto(0, 90, 30), 30);
    assert.equal(grantInto(90, 90, 30), 0, 'full pool takes nothing');
    assert.equal(grantInto(10, 90, 0), 0);
    assert.equal(grantInto(10, 90, -5), 0, 'a negative grant takes nothing away');
    assert.equal(grantInto(0, 0, 30), 0, 'no capacity');
  });

  QUnit.test('a reload draws what fits and what the reserve holds', (assert) => {
    assert.equal(reloadDraw(10, 30, 90), 20);
    assert.equal(reloadDraw(10, 30, 5), 5, 'short reserve');
    assert.equal(reloadDraw(30, 30, 90), 0, 'full magazine');
    assert.equal(reloadDraw(0, 30, 0), 0, 'empty reserve');
  });

  QUnit.test('a reload starts only with room, rounds and no reload running', (assert) => {
    assert.true(canStartReload(10, 30, 90, false));
    assert.false(canStartReload(30, 30, 90, false), 'full magazine');
    assert.false(canStartReload(10, 30, 0, false), 'empty reserve');
    assert.false(canStartReload(10, 30, 90, true), 'already reloading');
    assert.false(canStartReload(0, 0, 90, false), 'no magazine');
  });

  QUnit.test('a pickup fills the reserve first, then the magazine', (assert) => {
    assert.deepEqual(pickupGrant(30, { loaded: 5, capacity: 30, reserve: 70, reserveMax: 90 }), { toReserve: 20, toMagazine: 0 });
    assert.deepEqual(pickupGrant(30, { loaded: 5, capacity: 30, reserve: 90, reserveMax: 90 }), { toReserve: 0, toMagazine: 25 });
    assert.deepEqual(pickupGrant(30, { loaded: 30, capacity: 30, reserve: 90, reserveMax: 90 }), { toReserve: 0, toMagazine: 0 });
  });

  QUnit.test('LoadoutAmmo adds, refills and reports changes', (assert) => {
    const host = fakeHost(5, 30, 90);
    const ammo = new LoadoutAmmo(host);
    ammo.reserve = 80;

    assert.equal(ammo.addReserve(30), 10);
    assert.true(ammo.isReserveFull());
    assert.equal(ammo.addReserve(30), 0);
    assert.equal(host.changes, 1, 'no change event when nothing was added');

    assert.equal(ammo.addMagazine(10), 10);
    assert.equal(host.rounds, 15);
    assert.false(ammo.isMagazineFull());

    ammo.reserve = 0;
    assert.false(ammo.canReload(false), 'no reserve, no reload');

    ammo.refill();
    assert.equal(host.rounds, 30);
    assert.equal(ammo.reserve, 90);
    assert.true(ammo.isMagazineFull());
  });
});
